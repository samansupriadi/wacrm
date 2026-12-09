-- ============================================================
-- 075_divisions
--
-- Divisions (teams) inside an account:
--   * divisions / division_members — admins group agents;
--   * conversations.division_id — route a conversation to a division
--     and filter the inbox by it;
--   * divisions.mask_contacts — agents and viewers in a masked
--     division see contact phone numbers masked in the app UI.
--
-- Masking is a display rule, not an access-control boundary: the rows
-- are still readable through RLS like before (the inbox needs the
-- contact to send). Writes go through /api/divisions (admin only).
-- ============================================================

CREATE TABLE IF NOT EXISTS divisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  mask_contacts BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT divisions_id_account_unique UNIQUE (id, account_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_divisions_account_name
  ON divisions (account_id, lower(name));

DROP TRIGGER IF EXISTS set_updated_at ON divisions;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON divisions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS division_members (
  division_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (division_id, user_id),
  CONSTRAINT division_members_division_fk
    FOREIGN KEY (division_id, account_id)
    REFERENCES divisions (id, account_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_division_members_user
  ON division_members (user_id);
CREATE INDEX IF NOT EXISTS idx_division_members_account
  ON division_members (account_id);

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS division_id UUID;

-- Same-account guarantee; deleting a division only clears division_id.
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_division_fk;
ALTER TABLE conversations ADD CONSTRAINT conversations_division_fk
  FOREIGN KEY (division_id, account_id)
  REFERENCES divisions (id, account_id) ON DELETE SET NULL (division_id);

CREATE INDEX IF NOT EXISTS idx_conversations_division
  ON conversations (division_id)
  WHERE division_id IS NOT NULL;

ALTER TABLE divisions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "divisions_select_members" ON divisions;
CREATE POLICY "divisions_select_members" ON divisions
  FOR SELECT USING (is_account_member(account_id));

ALTER TABLE division_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "division_members_select_members" ON division_members;
CREATE POLICY "division_members_select_members" ON division_members
  FOR SELECT USING (is_account_member(account_id));

-- ============================================================
-- redeem_invitation — redefined with the 075 tables added to the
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
    -- 074: export history.
    UNION ALL SELECT 1 FROM export_jobs WHERE account_id = v_old_account_id
    -- 075: divisions.
    UNION ALL SELECT 1 FROM divisions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM division_members WHERE account_id = v_old_account_id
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
