-- ==============================================================================
-- Migration: 0007_followup_sequences_and_copilot.sql
-- Description: Multi-step follow-up sequences, SKIP LOCKED enrollment queue,
--              1-Click HITL DM Copilot state, delivery ledger, and RLS.
-- ==============================================================================

-- 1. Follow-Up Sequences
CREATE TABLE IF NOT EXISTS followup_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  stop_on_link_click BOOLEAN NOT NULL DEFAULT true,
  stop_on_reply BOOLEAN NOT NULL DEFAULT true,
  stop_on_conversion BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS followup_sequences_workspace_idx
  ON followup_sequences (workspace_id, account_id, status);

-- 2. Follow-Up Steps
CREATE TABLE IF NOT EXISTS followup_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence_id UUID NOT NULL REFERENCES followup_sequences(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  step_order INT NOT NULL CHECK (step_order >= 1),
  action_mode TEXT NOT NULL DEFAULT 'hitl_dm_copilot'
    CHECK (action_mode IN ('comment_reply', 'hitl_dm_copilot', 'outbound_webhook', 'partner_dm_api')),
  delay_minutes INT NOT NULL DEFAULT 60 CHECK (delay_minutes >= 0),
  condition_type TEXT NOT NULL DEFAULT 'if_no_click'
    CHECK (condition_type IN ('always', 'if_no_click', 'if_clicked', 'if_no_reply')),
  message_template TEXT NOT NULL,
  destination_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT followup_steps_sequence_order_unique UNIQUE (sequence_id, step_order)
);
CREATE INDEX IF NOT EXISTS followup_steps_seq_idx ON followup_steps (sequence_id, step_order);

-- Link automation_rules optionally to a follow-up sequence
ALTER TABLE automation_rules
  ADD COLUMN IF NOT EXISTS followup_sequence_id UUID REFERENCES followup_sequences(id) ON DELETE SET NULL;

-- 3. Follow-Up Enrollments (Atomic Queue + Copilot Inbox State)
CREATE TABLE IF NOT EXISTS followup_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sequence_id UUID NOT NULL REFERENCES followup_sequences(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  source_run_id UUID NOT NULL REFERENCES automation_runs(id) ON DELETE CASCADE,
  source_tracked_link_id UUID REFERENCES tracked_links(id) ON DELETE SET NULL,
  prospect_urn TEXT,
  prospect_handle TEXT,
  post_urn TEXT NOT NULL,
  root_comment_urn TEXT NOT NULL,
  current_step_order INT NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN (
      'active', 'processing', 'awaiting_operator', 'completed',
      'cancelled_clicked', 'cancelled_replied', 'cancelled_converted',
      'cancelled_manual', 'expired_pii', 'failed'
    )),
  next_step_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  rendered_draft TEXT,
  operator_notified_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  pii_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT followup_enrollments_seq_run_unique UNIQUE (sequence_id, source_run_id)
);
CREATE INDEX IF NOT EXISTS followup_enrollments_queue_idx
  ON followup_enrollments (status, next_step_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS followup_enrollments_copilot_idx
  ON followup_enrollments (workspace_id, status, updated_at DESC)
  WHERE status = 'awaiting_operator';
CREATE INDEX IF NOT EXISTS followup_enrollments_link_idx
  ON followup_enrollments (source_tracked_link_id) WHERE source_tracked_link_id IS NOT NULL;

-- 4. Follow-Up Delivery Ledger
CREATE TABLE IF NOT EXISTS followup_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  enrollment_id UUID NOT NULL REFERENCES followup_enrollments(id) ON DELETE CASCADE,
  step_id UUID REFERENCES followup_steps(id) ON DELETE SET NULL,
  action_mode TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'awaiting_operator', 'skipped', 'failed', 'unknown_delivery')),
  external_message_id TEXT,
  reason TEXT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS followup_deliveries_enrollment_idx
  ON followup_deliveries (enrollment_id, executed_at DESC);

-- 5. Queue Lease & Reaper Functions (FOR UPDATE SKIP LOCKED)
CREATE OR REPLACE FUNCTION claim_due_followups(batch_size INT DEFAULT 20)
RETURNS SETOF followup_enrollments
LANGUAGE sql
AS $$
  UPDATE followup_enrollments
  SET status = 'processing', claimed_at = now(), updated_at = now()
  WHERE id IN (
    SELECT id FROM followup_enrollments
    WHERE status = 'active'
      AND next_step_at <= now()
    ORDER BY next_step_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT batch_size
  )
  RETURNING *;
$$;

CREATE OR REPLACE FUNCTION reap_stuck_followups(timeout_seconds INT DEFAULT 300)
RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
  reaped_count INT;
BEGIN
  WITH reaped AS (
    UPDATE followup_enrollments
    SET status = 'failed',
        claimed_at = NULL,
        updated_at = now()
    WHERE status = 'processing'
      AND claimed_at < (now() - (timeout_seconds || ' seconds')::interval)
    RETURNING id
  )
  SELECT count(*) INTO reaped_count FROM reaped;
  RETURN reaped_count;
END;
$$;

-- 6. Strict Multi-Tenant Row-Level Security (RLS)
ALTER TABLE followup_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE followup_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE followup_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE followup_deliveries ENABLE ROW LEVEL SECURITY;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO service_role;

CREATE POLICY workspace_isolation_followup_sequences ON followup_sequences
  FOR ALL USING (workspace_id IN (SELECT id FROM workspaces WHERE owner_id = auth.uid()::text));

CREATE POLICY workspace_isolation_followup_steps ON followup_steps
  FOR ALL USING (workspace_id IN (SELECT id FROM workspaces WHERE owner_id = auth.uid()::text));

CREATE POLICY workspace_isolation_followup_enrollments ON followup_enrollments
  FOR ALL USING (workspace_id IN (SELECT id FROM workspaces WHERE owner_id = auth.uid()::text));

CREATE POLICY workspace_isolation_followup_deliveries ON followup_deliveries
  FOR ALL USING (workspace_id IN (SELECT id FROM workspaces WHERE owner_id = auth.uid()::text));
