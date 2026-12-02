-- ==============================================================================
-- Migration: 0005_engine_hardening_and_v2.sql
-- Description: Fix social_accounts restricted status check, add workspace_settings,
--              universal triggers (story_reply, dm, live_comment), follow-gate,
--              quick replies, leads table, atomic click RPC, and run attribution.
-- ==============================================================================

-- 1. Fix social_accounts status CHECK constraint to include 'restricted' (Meta 368)
ALTER TABLE social_accounts
  DROP CONSTRAINT IF EXISTS social_accounts_status_check;

ALTER TABLE social_accounts
  ADD CONSTRAINT social_accounts_status_check
  CHECK (status IN ('connected', 'needs_reauth', 'restricted', 'disconnected'));

-- 2. Workspace Settings (Runtime White-Label & Universal Engine Configuration)
CREATE TABLE IF NOT EXISTS workspace_settings (
  workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  brand_name TEXT NOT NULL DEFAULT 'Insent',
  shortlink_base_url TEXT,
  disclosure_text TEXT NOT NULL DEFAULT 'Automated response via Insent Social Connect.',
  default_hourly_cap INT NOT NULL DEFAULT 600,
  default_daily_cap_per_rule INT NOT NULL DEFAULT 5000,
  retention_days INT NOT NULL DEFAULT 30,
  outbound_webhook_url TEXT,
  outbound_webhook_secret TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Universal Automation Rules Extensions (Multi-trigger, Exclude Keywords, Quick Replies, Follow-Gate)
ALTER TABLE automation_rules
  ADD COLUMN IF NOT EXISTS trigger_type TEXT NOT NULL DEFAULT 'comment'
    CHECK (trigger_type IN ('comment', 'story_reply', 'dm', 'live_comment')),
  ADD COLUMN IF NOT EXISTS exclude_keywords TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS catch_all BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS quick_replies JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS follow_gate_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS follow_gate_message TEXT,
  ADD COLUMN IF NOT EXISTS delay_seconds INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS automation_rules_trigger_idx
  ON automation_rules (account_id, trigger_type, status);

-- 4. Automation Runs Extensions (Trigger Type & Rule Daily Send Index)
ALTER TABLE automation_runs
  ADD COLUMN IF NOT EXISTS trigger_type TEXT NOT NULL DEFAULT 'comment';

CREATE INDEX IF NOT EXISTS automation_runs_rule_sent_idx
  ON automation_runs (rule_id, sent_at DESC)
  WHERE status = 'sent';

-- 5. Tracked Links Attribution to Run ID
ALTER TABLE tracked_links
  ADD COLUMN IF NOT EXISTS run_id UUID REFERENCES automation_runs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS tracked_links_run_idx ON tracked_links(run_id);

-- 6. Captured Leads Table
CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  account_id UUID REFERENCES social_accounts(id) ON DELETE SET NULL,
  rule_id UUID REFERENCES automation_rules(id) ON DELETE SET NULL,
  run_id UUID REFERENCES automation_runs(id) ON DELETE SET NULL,
  sender_id TEXT NOT NULL,
  sender_username TEXT,
  email TEXT,
  phone TEXT,
  captured_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS leads_workspace_idx ON leads(workspace_id, created_at DESC);

-- 7. Atomic Link Click Increment RPC (Prevents Lost-Update Races)
CREATE OR REPLACE FUNCTION increment_link_click(p_link_id UUID)
RETURNS VOID
LANGUAGE sql
AS $$
  UPDATE tracked_links
  SET click_count = click_count + 1,
      updated_at = now()
  WHERE id = p_link_id;
$$;

-- 8. Atomic Daily Counters Upsert RPC
CREATE OR REPLACE FUNCTION upsert_daily_counter(
  p_workspace_id UUID,
  p_account_id UUID,
  p_runs INT DEFAULT 0,
  p_sends INT DEFAULT 0,
  p_errors INT DEFAULT 0
)
RETURNS VOID
LANGUAGE sql
AS $$
  INSERT INTO daily_counters (workspace_id, account_id, date, total_runs, total_sends, total_errors)
  VALUES (p_workspace_id, p_account_id, CURRENT_DATE, p_runs, p_sends, p_errors)
  ON CONFLICT (account_id, date)
  DO UPDATE SET
    total_runs = daily_counters.total_runs + EXCLUDED.total_runs,
    total_sends = daily_counters.total_sends + EXCLUDED.total_sends,
    total_errors = daily_counters.total_errors + EXCLUDED.total_errors,
    updated_at = now();
$$;

-- 9. RLS Policies for New Tables
ALTER TABLE workspace_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;

CREATE POLICY workspace_isolation_workspace_settings ON workspace_settings
  FOR ALL USING (workspace_id IN (SELECT id FROM workspaces WHERE owner_id = auth.uid()::text));

CREATE POLICY workspace_isolation_leads ON leads
  FOR ALL USING (workspace_id IN (SELECT id FROM workspaces WHERE owner_id = auth.uid()::text));
