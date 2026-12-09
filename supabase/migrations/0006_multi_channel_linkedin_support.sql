-- ==============================================================================
-- Migration: 0006_multi_channel_linkedin_support.sql
-- Description: Multi-channel refresh tokens, daily caps, LinkedIn metadata,
--              nested comment_reply trigger type, and 24h PII retention columns.
-- ==============================================================================

-- 1. Social Accounts: Encrypted Refresh Tokens, Account Type, Daily Caps & Metadata
ALTER TABLE social_accounts
  ADD COLUMN IF NOT EXISTS encrypted_refresh_token TEXT,
  ADD COLUMN IF NOT EXISTS refresh_token_iv TEXT,
  ADD COLUMN IF NOT EXISTS refresh_token_auth_tag TEXT,
  ADD COLUMN IF NOT EXISTS refresh_token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'creator'
    CHECK (account_type IN ('creator', 'business', 'organization', 'member')),
  ADD COLUMN IF NOT EXISTS daily_cap INT NOT NULL DEFAULT 5000,
  ADD COLUMN IF NOT EXISTS account_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Automation Rules: Support nested 'comment_reply' trigger & channel_options
ALTER TABLE automation_rules
  DROP CONSTRAINT IF EXISTS automation_rules_trigger_type_check;

ALTER TABLE automation_rules
  ADD CONSTRAINT automation_rules_trigger_type_check
  CHECK (trigger_type IN ('comment', 'story_reply', 'dm', 'live_comment', 'comment_reply'));

ALTER TABLE automation_rules
  ADD COLUMN IF NOT EXISTS channel_options JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. Automation Runs: Channel attribution, parent comment URN, and PII expiry
ALTER TABLE automation_runs
  ADD COLUMN IF NOT EXISTS channel_platform TEXT NOT NULL DEFAULT 'instagram',
  ADD COLUMN IF NOT EXISTS parent_comment_id TEXT,
  ADD COLUMN IF NOT EXISTS actor_urn TEXT,
  ADD COLUMN IF NOT EXISTS pii_expires_at TIMESTAMPTZ;

UPDATE automation_runs ar
SET channel_platform = sa.platform
FROM social_accounts sa
WHERE ar.account_id = sa.id
  AND ar.channel_platform = 'instagram'
  AND sa.platform <> 'instagram';

CREATE INDEX IF NOT EXISTS automation_runs_channel_pii_idx
  ON automation_runs (channel_platform, pii_expires_at)
  WHERE commenter_id IS NOT NULL;

-- 4. Update claim_pending_runs to enforce Meta 6.5d window for Instagram
--    while respecting channel-specific eligibility for LinkedIn runs.
CREATE OR REPLACE FUNCTION claim_pending_runs(batch_size INT, max_age_seconds INT DEFAULT 561600)
RETURNS SETOF automation_runs
LANGUAGE sql
AS $$
  UPDATE automation_runs
  SET status = 'sending', claimed_at = now(), updated_at = now()
  WHERE id IN (
    SELECT id FROM automation_runs
    WHERE status = 'pending'
      AND run_at <= now()
      AND (
        (channel_platform = 'instagram' AND created_at >= (now() - (max_age_seconds || ' seconds')::interval))
        OR
        (channel_platform <> 'instagram' AND (pii_expires_at IS NULL OR pii_expires_at >= now()))
      )
    ORDER BY run_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT batch_size
  )
  RETURNING *;
$$;
