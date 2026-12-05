-- ============================================================
-- 064_affiliates
--
-- Affiliate / referral program.
--
--   affiliate_settings    — singleton: commission %, hold period,
--                           minimum payout, recurring window, on/off
--   affiliates            — one row per account that joined (its code
--                           and bank details for payouts)
--   accounts.referred_by_account_id / referred_at — attribution
--   affiliate_commissions — one per paid invoice of a referred account
--   affiliate_payouts     — payout requests; commissions are linked to
--                           the payout that pays them
--
-- Attribution: the signup form sends `referral_code` in the auth user
-- metadata; an AFTER INSERT trigger on accounts resolves it to the
-- referring account. Commission: an AFTER UPDATE trigger on
-- billing_invoices records it when an invoice becomes paid. Neither
-- trigger may ever raise — signup and payment must not fail because of
-- the affiliate program.
--
-- Tenants read their own rows (admins+); every write goes through the
-- API with the service role or the SECURITY DEFINER functions below.
--
-- Idempotent — safe to re-run.
-- ============================================================

-- ------------------------------------------------------------
-- Settings
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS affiliate_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  commission_percent NUMERIC(5,2) NOT NULL DEFAULT 20 CHECK (commission_percent BETWEEN 0 AND 100),
  -- Commission on every paid invoice for this many months after the
  -- referral signed up (0 = first paid invoice only).
  recurring_months INTEGER NOT NULL DEFAULT 12 CHECK (recurring_months BETWEEN 0 AND 120),
  -- Days a commission is held before it can be paid out (refund window).
  hold_days INTEGER NOT NULL DEFAULT 14 CHECK (hold_days BETWEEN 0 AND 365),
  min_payout_idr BIGINT NOT NULL DEFAULT 100000 CHECK (min_payout_idr >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE affiliate_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO affiliate_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "affiliate_settings_select_all" ON affiliate_settings;
CREATE POLICY "affiliate_settings_select_all" ON affiliate_settings
  FOR SELECT TO authenticated USING (TRUE);

DROP TRIGGER IF EXISTS set_updated_at ON affiliate_settings;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON affiliate_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ------------------------------------------------------------
-- Affiliates
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS affiliates (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{4,16}$'),
  bank_name TEXT CHECK (bank_name IS NULL OR char_length(bank_name) <= 60),
  bank_account_number TEXT CHECK (bank_account_number IS NULL OR bank_account_number ~ '^[0-9 -]{4,34}$'),
  bank_account_holder TEXT CHECK (bank_account_holder IS NULL OR char_length(bank_account_holder) <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE affiliates ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON affiliates;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON affiliates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "affiliates_select_admins" ON affiliates;
CREATE POLICY "affiliates_select_admins" ON affiliates
  FOR SELECT USING (is_account_member(account_id, 'admin'));

-- ------------------------------------------------------------
-- Attribution on accounts
-- ------------------------------------------------------------
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS referred_by_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referred_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_accounts_referred_by
  ON accounts(referred_by_account_id) WHERE referred_by_account_id IS NOT NULL;

CREATE OR REPLACE FUNCTION attribute_account_referral()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT;
  v_referrer UUID;
BEGIN
  BEGIN
    SELECT upper(trim(u.raw_user_meta_data->>'referral_code'))
    INTO v_code
    FROM auth.users u
    WHERE u.id = NEW.owner_user_id;

    IF v_code IS NULL OR v_code !~ '^[A-Z0-9]{4,16}$' THEN
      RETURN NEW;
    END IF;
    IF NOT (SELECT is_enabled FROM affiliate_settings WHERE id) THEN
      RETURN NEW;
    END IF;

    SELECT a.account_id INTO v_referrer FROM affiliates a WHERE a.code = v_code;
    IF v_referrer IS NULL OR v_referrer = NEW.id THEN
      RETURN NEW;
    END IF;

    UPDATE accounts
    SET referred_by_account_id = v_referrer, referred_at = NOW()
    WHERE id = NEW.id AND referred_by_account_id IS NULL;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'referral attribution skipped for account %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS attribute_account_referral ON accounts;
CREATE TRIGGER attribute_account_referral AFTER INSERT ON accounts
  FOR EACH ROW EXECUTE FUNCTION attribute_account_referral();

-- ------------------------------------------------------------
-- Payouts (before commissions: commissions reference them)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS affiliate_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_account_id UUID NOT NULL REFERENCES affiliates(account_id) ON DELETE CASCADE,
  amount_idr BIGINT NOT NULL CHECK (amount_idr > 0),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'paid', 'rejected')),
  bank_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_affiliate_payouts_affiliate
  ON affiliate_payouts(affiliate_account_id, requested_at DESC);
-- At most one open request per affiliate.
CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliate_payouts_one_open
  ON affiliate_payouts(affiliate_account_id) WHERE status = 'requested';
ALTER TABLE affiliate_payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "affiliate_payouts_select_admins" ON affiliate_payouts;
CREATE POLICY "affiliate_payouts_select_admins" ON affiliate_payouts
  FOR SELECT USING (is_account_member(affiliate_account_id, 'admin'));

-- ------------------------------------------------------------
-- Commissions
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS affiliate_commissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_account_id UUID NOT NULL REFERENCES affiliates(account_id) ON DELETE CASCADE,
  -- SET NULL keeps the earned commission if the referred account is deleted.
  referred_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  invoice_id UUID NOT NULL UNIQUE REFERENCES billing_invoices(id) ON DELETE CASCADE,
  invoice_amount_idr BIGINT NOT NULL,
  percent NUMERIC(5,2) NOT NULL,
  amount_idr BIGINT NOT NULL CHECK (amount_idr >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'void')),
  payout_id UUID REFERENCES affiliate_payouts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_affiliate
  ON affiliate_commissions(affiliate_account_id, created_at DESC);
ALTER TABLE affiliate_commissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "affiliate_commissions_select_admins" ON affiliate_commissions;
CREATE POLICY "affiliate_commissions_select_admins" ON affiliate_commissions
  FOR SELECT USING (is_account_member(affiliate_account_id, 'admin'));

CREATE OR REPLACE FUNCTION record_affiliate_commission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cfg affiliate_settings%ROWTYPE;
  v_referrer UUID;
  v_referred_at TIMESTAMPTZ;
  v_prior_paid INTEGER;
BEGIN
  IF NEW.status <> 'paid' OR OLD.status = 'paid' THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT * INTO cfg FROM affiliate_settings WHERE id;
    IF NOT FOUND OR NOT cfg.is_enabled OR cfg.commission_percent <= 0 THEN
      RETURN NEW;
    END IF;

    SELECT referred_by_account_id, referred_at INTO v_referrer, v_referred_at
    FROM accounts WHERE id = NEW.account_id;
    IF v_referrer IS NULL OR NOT EXISTS (SELECT 1 FROM affiliates WHERE account_id = v_referrer) THEN
      RETURN NEW;
    END IF;

    IF cfg.recurring_months = 0 THEN
      SELECT COUNT(*) INTO v_prior_paid FROM billing_invoices
      WHERE account_id = NEW.account_id AND status = 'paid' AND id <> NEW.id;
      IF v_prior_paid > 0 THEN
        RETURN NEW;
      END IF;
    ELSIF v_referred_at IS NOT NULL
      AND NOW() > v_referred_at + make_interval(months => cfg.recurring_months) THEN
      RETURN NEW;
    END IF;

    INSERT INTO affiliate_commissions
      (affiliate_account_id, referred_account_id, invoice_id, invoice_amount_idr, percent, amount_idr)
    VALUES
      (v_referrer, NEW.account_id, NEW.id, NEW.amount_idr, cfg.commission_percent,
       floor(NEW.amount_idr * cfg.commission_percent / 100))
    ON CONFLICT (invoice_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'affiliate commission skipped for invoice %: %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS record_affiliate_commission ON billing_invoices;
CREATE TRIGGER record_affiliate_commission AFTER UPDATE OF status ON billing_invoices
  FOR EACH ROW EXECUTE FUNCTION record_affiliate_commission();

-- ------------------------------------------------------------
-- Payout workflow (service role only)
-- ------------------------------------------------------------

-- Commissions an affiliate can withdraw now: pending, past the hold
-- period, not already attached to an open payout.
CREATE OR REPLACE FUNCTION affiliate_available_idr(p_affiliate UUID)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(c.amount_idr), 0)::BIGINT
  FROM affiliate_commissions c, affiliate_settings s
  WHERE s.id
    AND c.affiliate_account_id = p_affiliate
    AND c.status = 'pending'
    AND c.payout_id IS NULL
    AND c.created_at <= NOW() - make_interval(days => s.hold_days);
$$;

CREATE OR REPLACE FUNCTION request_affiliate_payout(p_affiliate UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  aff affiliates%ROWTYPE;
  cfg affiliate_settings%ROWTYPE;
  v_amount BIGINT;
  v_payout UUID;
BEGIN
  SELECT * INTO aff FROM affiliates WHERE account_id = p_affiliate FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'affiliate:not_found';
  END IF;
  IF aff.bank_account_number IS NULL OR aff.bank_name IS NULL OR aff.bank_account_holder IS NULL THEN
    RAISE EXCEPTION 'affiliate:bank_missing';
  END IF;
  IF EXISTS (SELECT 1 FROM affiliate_payouts WHERE affiliate_account_id = p_affiliate AND status = 'requested') THEN
    RAISE EXCEPTION 'affiliate:open_request';
  END IF;
  SELECT * INTO cfg FROM affiliate_settings WHERE id;
  v_amount := affiliate_available_idr(p_affiliate);
  IF v_amount <= 0 OR v_amount < cfg.min_payout_idr THEN
    RAISE EXCEPTION 'affiliate:below_minimum';
  END IF;

  INSERT INTO affiliate_payouts (affiliate_account_id, amount_idr, bank_snapshot)
  VALUES (p_affiliate, v_amount, jsonb_build_object(
    'bank_name', aff.bank_name,
    'account_number', aff.bank_account_number,
    'account_holder', aff.bank_account_holder))
  RETURNING id INTO v_payout;

  UPDATE affiliate_commissions c
  SET payout_id = v_payout
  FROM affiliate_settings s
  WHERE s.id
    AND c.affiliate_account_id = p_affiliate
    AND c.status = 'pending'
    AND c.payout_id IS NULL
    AND c.created_at <= NOW() - make_interval(days => s.hold_days);

  RETURN v_payout;
END;
$$;

-- p_status: 'paid' settles the linked commissions; 'rejected' releases
-- them so they can be requested again.
CREATE OR REPLACE FUNCTION resolve_affiliate_payout(p_payout UUID, p_status TEXT, p_note TEXT DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_status NOT IN ('paid', 'rejected') THEN
    RAISE EXCEPTION 'affiliate:invalid_status';
  END IF;
  UPDATE affiliate_payouts
  SET status = p_status, note = p_note, resolved_at = NOW()
  WHERE id = p_payout AND status = 'requested';
  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;
  IF p_status = 'paid' THEN
    UPDATE affiliate_commissions SET status = 'paid' WHERE payout_id = p_payout;
  ELSE
    UPDATE affiliate_commissions SET payout_id = NULL WHERE payout_id = p_payout;
  END IF;
  RETURN TRUE;
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'affiliate_available_idr(uuid)',
    'request_affiliate_payout(uuid)',
    'resolve_affiliate_payout(uuid, text, text)'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

-- ============================================================
-- redeem_invitation — redefined from 061 with `affiliates` added to the
-- "old account has data" check (the function deletes the joiner's
-- personal account, which would cascade away an affiliate's code and
-- unpaid commissions).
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
