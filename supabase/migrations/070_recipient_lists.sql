-- ============================================================
-- 070_recipient_lists
--
-- Saved recipient lists for broadcasts: a named, reusable set of
-- contacts (like Qontak's "Recipient List"). A broadcast can target one
-- or more lists instead of re-picking tags / a CSV every time.
--
-- Writes go through the /api/recipient-lists routes (agent role check +
-- service-role client), so members only get SELECT policies here.
-- Composite foreign keys keep a member's list and contact inside the
-- same account as the member row.
--
-- Idempotent — safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS recipient_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT recipient_lists_id_account_unique UNIQUE (id, account_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_recipient_lists_account_name
  ON recipient_lists (account_id, lower(name));

DROP TRIGGER IF EXISTS set_updated_at ON recipient_lists;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON recipient_lists
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Lets recipient_list_members reference (contact, account) as a pair.
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_id_account
  ON contacts (id, account_id);

CREATE TABLE IF NOT EXISTS recipient_list_members (
  list_id UUID NOT NULL,
  contact_id UUID NOT NULL,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (list_id, contact_id),
  CONSTRAINT recipient_list_members_list_fk
    FOREIGN KEY (list_id, account_id)
    REFERENCES recipient_lists (id, account_id) ON DELETE CASCADE,
  CONSTRAINT recipient_list_members_contact_fk
    FOREIGN KEY (contact_id, account_id)
    REFERENCES contacts (id, account_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_recipient_list_members_contact
  ON recipient_list_members (contact_id);
CREATE INDEX IF NOT EXISTS idx_recipient_list_members_account
  ON recipient_list_members (account_id);

ALTER TABLE recipient_lists ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "recipient_lists_select_members" ON recipient_lists;
CREATE POLICY "recipient_lists_select_members" ON recipient_lists
  FOR SELECT USING (is_account_member(account_id));

ALTER TABLE recipient_list_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "recipient_list_members_select_members" ON recipient_list_members;
CREATE POLICY "recipient_list_members_select_members" ON recipient_list_members
  FOR SELECT USING (is_account_member(account_id));

-- ============================================================
-- redeem_invitation — redefined from 069 with the recipient lists
-- added to the "old account has data" check.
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
