-- ============================================================
-- 069_social_feed_automation
--
--   social_comments — now also holds comments on posts NOT published
--                     from the app (real-time via the Meta webhook
--                     `feed` / `comments` fields, or pulled from the
--                     Feed tab). `object_*` describe the post/media.
--   social_comment_rules — keyword auto-replies on comments: a public
--                     reply and/or a private reply (DM) to the
--                     commenter. Each comment is checked once
--                     (`rules_checked_at`).
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE social_comments
  ADD COLUMN IF NOT EXISTS object_id TEXT CHECK (object_id IS NULL OR char_length(object_id) <= 100),
  ADD COLUMN IF NOT EXISTS object_caption TEXT CHECK (object_caption IS NULL OR char_length(object_caption) <= 500),
  ADD COLUMN IF NOT EXISTS object_permalink TEXT CHECK (object_permalink IS NULL OR char_length(object_permalink) <= 2048),
  ADD COLUMN IF NOT EXISTS rules_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rule_id UUID,
  ADD COLUMN IF NOT EXISTS auto_replied_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS auto_error TEXT CHECK (auto_error IS NULL OR char_length(auto_error) <= 500);

-- Comments stored before rules existed are never auto-answered.
UPDATE social_comments SET rules_checked_at = NOW()
 WHERE rules_checked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_social_comments_object
  ON social_comments (social_account_id, object_id);
CREATE INDEX IF NOT EXISTS idx_social_comments_unchecked
  ON social_comments (commented_at)
  WHERE rules_checked_at IS NULL AND NOT is_own;

CREATE TABLE IF NOT EXISTS social_comment_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  -- Empty = every connected Facebook/Instagram account.
  social_account_ids UUID[] NOT NULL DEFAULT '{}',
  -- Only comments on this post/media id; NULL = any post.
  object_id TEXT CHECK (object_id IS NULL OR char_length(object_id) <= 100),
  -- Lowercase; matches when the comment contains any. Empty = any comment.
  keywords TEXT[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(keywords) <= 20),
  reply_text TEXT NOT NULL DEFAULT '' CHECK (char_length(reply_text) <= 1000),
  dm_text TEXT NOT NULL DEFAULT '' CHECK (char_length(dm_text) <= 1000),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  fired_count INTEGER NOT NULL DEFAULT 0,
  last_fired_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT social_comment_rules_has_action
    CHECK (reply_text <> '' OR dm_text <> '')
);

CREATE INDEX IF NOT EXISTS idx_social_comment_rules_account
  ON social_comment_rules (account_id) WHERE active;

DROP TRIGGER IF EXISTS set_updated_at ON social_comment_rules;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON social_comment_rules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE social_comment_rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "social_comment_rules_select_members" ON social_comment_rules;
CREATE POLICY "social_comment_rules_select_members" ON social_comment_rules
  FOR SELECT USING (is_account_member(account_id));

-- Count a firing atomically (service role only).
CREATE OR REPLACE FUNCTION public.social_rule_fired(p_rule UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE social_comment_rules
     SET fired_count = fired_count + 1, last_fired_at = NOW()
   WHERE id = p_rule;
$$;

ALTER FUNCTION public.social_rule_fired(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.social_rule_fired(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.social_rule_fired(UUID) TO service_role;

-- ============================================================
-- redeem_invitation — redefined from 068 with the comment
-- auto-reply rules added to the "old account has data" check.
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
    UNION ALL SELECT 1 FROM social_comment_rules WHERE account_id = v_old_account_id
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
