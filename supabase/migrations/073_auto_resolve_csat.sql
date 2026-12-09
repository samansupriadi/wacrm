-- ============================================================
-- 073_auto_resolve_csat
--
-- * Idle auto-resolve: when the business spoke last and the customer
--   has been silent for `auto_resolve_idle_minutes`, the cron
--   (/api/inbox/cron) closes the conversation.
-- * CSAT: after a conversation is closed (by an agent or by idle
--   auto-resolve) and the 24 h customer-service window is still open,
--   the cron sends a 1â€“5 rating list message. The customer's tap is
--   captured by the WhatsApp webhook into csat_surveys.score and does
--   not reopen the conversation.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS auto_resolve_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS auto_resolve_idle_minutes INTEGER NOT NULL DEFAULT 1440,
  ADD COLUMN IF NOT EXISTS csat_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS csat_question TEXT;

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_auto_resolve_valid;
ALTER TABLE accounts ADD CONSTRAINT accounts_auto_resolve_valid CHECK (
  auto_resolve_idle_minutes BETWEEN 15 AND 10080
  AND (csat_question IS NULL OR char_length(csat_question) <= 1024)
);

CREATE TABLE IF NOT EXISTS csat_surveys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  -- Agent assigned when the conversation was closed.
  agent_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  -- The close this survey is about; one survey per close.
  closed_at TIMESTAMPTZ NOT NULL,
  auto_resolved BOOLEAN NOT NULL DEFAULT false,
  sent_at TIMESTAMPTZ,
  send_error TEXT,
  score SMALLINT CHECK (score BETWEEN 1 AND 5),
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT csat_surveys_one_per_close UNIQUE (conversation_id, closed_at)
);

CREATE INDEX IF NOT EXISTS idx_csat_surveys_account_created
  ON csat_surveys (account_id, created_at DESC);

ALTER TABLE csat_surveys ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "csat_surveys_select_members" ON csat_surveys;
CREATE POLICY "csat_surveys_select_members" ON csat_surveys
  FOR SELECT USING (is_account_member(account_id));

-- Speeds up the idle scan: open conversations by last business reply.
CREATE INDEX IF NOT EXISTS idx_conversations_open_last_reply
  ON conversations (account_id, last_reply_at)
  WHERE status <> 'closed';

-- ============================================================
-- redeem_invitation — redefined with the 073 tables added to the
-- "old account has data" check.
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
    -- 070: saved broadcast recipient lists.
    UNION ALL SELECT 1 FROM recipient_lists WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM recipient_list_members WHERE account_id = v_old_account_id
    -- 073: CSAT surveys.
    UNION ALL SELECT 1 FROM csat_surveys WHERE account_id = v_old_account_id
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
