-- ============================================================
-- 067_social_publishing
--
-- Schedule and publish posts to social media (Facebook Pages,
-- Instagram professional accounts, Telegram channels/groups) — the
-- "content calendar" side of the product, next to the inbox.
--
--   social_accounts       — a connected destination; its token
--                           (Page token / Telegram bot token) encrypted
--                           with ENCRYPTION_KEY like WhatsApp tokens
--   social_posts          — one post: caption + library media + targets
--                           + when to publish
--   social_post_results   — per-target outcome (published id, permalink,
--                           error); Instagram videos wait here in
--                           'processing' until Meta finishes encoding
--
-- Writes go through the app's API (service role) so tokens never reach
-- the browser; members read posts/results, admins read accounts.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS social_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'telegram')),
  -- Page id / IG user id / Telegram chat id (numeric, may be negative)
  external_id TEXT NOT NULL CHECK (external_id ~ '^-?[0-9]{1,25}$'),
  name TEXT NOT NULL DEFAULT '',
  username TEXT,
  -- Facebook Page id that owns an Instagram account (publishing goes
  -- through the Page token).
  page_id TEXT CHECK (page_id IS NULL OR page_id ~ '^[0-9]{5,25}$'),
  access_token TEXT NOT NULL,
  connected_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT social_accounts_unique_target UNIQUE (account_id, platform, external_id)
);

CREATE INDEX IF NOT EXISTS idx_social_accounts_account
  ON social_accounts (account_id);

CREATE TABLE IF NOT EXISTS social_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  caption TEXT NOT NULL DEFAULT '' CHECK (char_length(caption) <= 5000),
  -- [{ "url": "...", "kind": "image"|"video", "name": "..." }]
  media JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(media) = 'array' AND jsonb_array_length(media) <= 10),
  -- social_accounts.id values
  target_ids UUID[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'publishing', 'published', 'partial', 'failed')),
  scheduled_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT social_posts_scheduled_needs_time
    CHECK (status <> 'scheduled' OR scheduled_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_social_posts_account_time
  ON social_posts (account_id, COALESCE(scheduled_at, created_at) DESC);
CREATE INDEX IF NOT EXISTS idx_social_posts_due
  ON social_posts (scheduled_at) WHERE status = 'scheduled';

CREATE TABLE IF NOT EXISTS social_post_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  social_account_id UUID REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'telegram')),
  target_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('processing', 'published', 'failed')),
  -- Instagram media container waiting for Meta to finish processing
  container_id TEXT,
  external_id TEXT,
  permalink TEXT,
  error TEXT,
  attempts INT NOT NULL DEFAULT 0,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT social_post_results_one_per_target UNIQUE (post_id, social_account_id)
);

CREATE INDEX IF NOT EXISTS idx_social_post_results_post
  ON social_post_results (post_id);
CREATE INDEX IF NOT EXISTS idx_social_post_results_processing
  ON social_post_results (updated_at) WHERE status = 'processing';

ALTER TABLE social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_post_results ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON social_accounts;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON social_accounts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON social_posts;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON social_posts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON social_post_results;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON social_post_results
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Reads only; every write goes through the API with the service role.
-- The app never selects access_token for the browser.
DROP POLICY IF EXISTS "social_accounts_select_members" ON social_accounts;
CREATE POLICY "social_accounts_select_members" ON social_accounts
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS "social_posts_select_members" ON social_posts;
CREATE POLICY "social_posts_select_members" ON social_posts
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS "social_post_results_select_members" ON social_post_results;
CREATE POLICY "social_post_results_select_members" ON social_post_results
  FOR SELECT USING (is_account_member(account_id));

-- Column-level: members must not read tokens even through PostgREST.
REVOKE SELECT ON social_accounts FROM authenticated, anon;
GRANT SELECT (id, account_id, platform, external_id, name, username, page_id,
  connected_by, created_at, updated_at) ON social_accounts TO authenticated;

-- ------------------------------------------------------------
-- Claim due posts for the scheduler (service role only). A post stuck
-- in 'publishing' for 10 minutes (crashed run) is claimed again; the
-- per-target results make re-running safe — published targets are
-- skipped.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_due_social_posts(p_limit INT DEFAULT 20)
RETURNS SETOF social_posts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE social_posts p
  SET status = 'publishing', locked_at = NOW()
  WHERE p.id IN (
    SELECT id FROM social_posts
    WHERE (status = 'scheduled' AND scheduled_at <= NOW())
       OR (status = 'publishing' AND locked_at < NOW() - INTERVAL '10 minutes')
    ORDER BY scheduled_at
    LIMIT GREATEST(1, LEAST(p_limit, 100))
    FOR UPDATE SKIP LOCKED
  )
  RETURNING p.*;
END;
$$;

ALTER FUNCTION public.claim_due_social_posts(INT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_due_social_posts(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_social_posts(INT) TO service_role;

-- ============================================================
-- redeem_invitation — redefined from 066 with the social publishing
-- tables added to the "old account has data" check.
-- ============================================================
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    -- 061: payment history, and a paid plan on the old account, are data
    -- the owner would lose if the account were deleted on join.
    UNION ALL SELECT 1 FROM billing_invoices WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM account_subscriptions WHERE account_id = v_old_account_id
      AND status = 'active' AND plan_id <> 'free'
    -- 064: an affiliate's code and earned commissions belong to this
    -- account; deleting it on join would lose unpaid money.
    UNION ALL SELECT 1 FROM affiliates WHERE account_id = v_old_account_id
    -- 065: uploaded library media.
    UNION ALL SELECT 1 FROM media_assets WHERE account_id = v_old_account_id
    -- 066: connected Instagram / Messenger channels.
    UNION ALL SELECT 1 FROM meta_channels WHERE account_id = v_old_account_id
    -- 067: connected social accounts, scheduled/published posts.
    UNION ALL SELECT 1 FROM social_accounts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM social_posts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM social_post_results WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
