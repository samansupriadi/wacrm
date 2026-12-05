-- ============================================================
-- 068_social_engage_bio
--
-- Second half of the social module:
--
--   social_post_results.metrics  — likes / comments / shares / reach /
--                                  saves read back from Meta
--   social_comments              — comments on published Facebook and
--                                  Instagram posts, synced by the cron,
--                                  answered from the dashboard
--   bio_pages                    — one public "link in bio" page per
--                                  account at /l/<slug>
--
-- Writes go through the app's API (service role); members read.
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE social_post_results
  ADD COLUMN IF NOT EXISTS metrics JSONB,
  ADD COLUMN IF NOT EXISTS metrics_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS comments_synced_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_social_post_results_sync
  ON social_post_results (published_at DESC)
  WHERE status = 'published' AND platform IN ('facebook', 'instagram');

CREATE TABLE IF NOT EXISTS social_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  social_account_id UUID NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  result_id UUID REFERENCES social_post_results(id) ON DELETE CASCADE,
  post_id UUID REFERENCES social_posts(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram')),
  external_id TEXT NOT NULL CHECK (char_length(external_id) <= 100),
  parent_external_id TEXT CHECK (parent_external_id IS NULL OR char_length(parent_external_id) <= 100),
  author_name TEXT NOT NULL DEFAULT '',
  author_id TEXT,
  text TEXT NOT NULL DEFAULT '' CHECK (char_length(text) <= 10000),
  commented_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  -- Written by the connected Page / IG account itself (our replies).
  is_own BOOLEAN NOT NULL DEFAULT FALSE,
  -- 'new' until someone replies or marks it done.
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'done')),
  replied_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  replied_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT social_comments_unique UNIQUE (social_account_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_social_comments_inbox
  ON social_comments (account_id, status, commented_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_comments_post
  ON social_comments (result_id, commented_at);

CREATE TABLE IF NOT EXISTS bio_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE
    CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  title TEXT NOT NULL DEFAULT '' CHECK (char_length(title) <= 80),
  bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 300),
  avatar_url TEXT CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 2048),
  theme TEXT NOT NULL DEFAULT 'violet'
    CHECK (theme IN ('violet', 'emerald', 'rose', 'amber', 'slate')),
  -- [{ "id": "abc123", "title": "...", "url": "https://..." }]
  links JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(links) = 'array' AND jsonb_array_length(links) <= 30),
  whatsapp_number TEXT CHECK (whatsapp_number IS NULL OR whatsapp_number ~ '^[0-9]{8,15}$'),
  whatsapp_text TEXT NOT NULL DEFAULT '' CHECK (char_length(whatsapp_text) <= 300),
  published BOOLEAN NOT NULL DEFAULT FALSE,
  views BIGINT NOT NULL DEFAULT 0,
  -- { "<link id>": <count>, "whatsapp": <count> }
  clicks JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(clicks) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS set_updated_at ON social_comments;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON social_comments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS set_updated_at ON bio_pages;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON bio_pages
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE social_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE bio_pages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "social_comments_select_members" ON social_comments;
CREATE POLICY "social_comments_select_members" ON social_comments
  FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS "bio_pages_select_members" ON bio_pages;
CREATE POLICY "bio_pages_select_members" ON bio_pages
  FOR SELECT USING (is_account_member(account_id));

-- ------------------------------------------------------------
-- Public page counters (service role only — the public route calls
-- this after its own rate limit). p_target NULL counts a view, else a
-- click on that link id (or 'whatsapp').
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bio_page_hit(p_slug TEXT, p_target TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_target IS NULL THEN
    UPDATE bio_pages SET views = views + 1
     WHERE slug = p_slug AND published;
  ELSIF p_target ~ '^[A-Za-z0-9_-]{1,40}$' THEN
    UPDATE bio_pages
       SET clicks = jsonb_set(
             clicks, ARRAY[p_target],
             to_jsonb(COALESCE((clicks->>p_target)::BIGINT, 0) + 1))
     WHERE slug = p_slug AND published;
  END IF;
END;
$$;

ALTER FUNCTION public.bio_page_hit(TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.bio_page_hit(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bio_page_hit(TEXT, TEXT) TO service_role;


-- ============================================================
-- redeem_invitation — redefined from 067 with the social comments and
-- bio page tables added to the "old account has data" check.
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
    UNION ALL SELECT 1 FROM social_comments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM bio_pages WHERE account_id = v_old_account_id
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
