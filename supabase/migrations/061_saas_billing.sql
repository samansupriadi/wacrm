-- ============================================================
-- 061_saas_billing
--
-- Turns a wacrm deployment into a hosted, multi-tenant SaaS:
-- every account (tenant) has a subscription to a plan, plans carry
-- usage limits, and payments (Midtrans) extend the subscription.
--
-- What this migration adds
--   1. `plans`                 — the price list + limits. Readable by
--                                anyone (the public /pricing page).
--   2. `account_subscriptions` — one row per account: plan, status,
--                                trial / period end. Members may read
--                                their own; ONLY the service role
--                                writes (billing webhook, platform
--                                admin API).
--   3. `billing_invoices`      — one row per checkout attempt. Admins
--                                of the account may read their own;
--                                only the service role writes.
--   4. `account_effective_plan(account_id)` — the plan whose limits
--                                apply right now (expired trial / lapsed
--                                period ⇒ the free plan).
--   5. Limit triggers on contacts / broadcasts that refuse inserts made
--      by a signed-in user once the plan limit is reached. Inserts made
--      by the service role (auth.uid() IS NULL — the inbound webhook,
--      the public API key path) are never blocked: an inbound customer
--      message must not be lost because the tenant is over quota.
--   6. `apply_paid_invoice(invoice_id)` — idempotent, atomic: marks an
--      invoice paid and extends the subscription.
--   7. New accounts get a trial subscription automatically; existing
--      accounts are backfilled the same way.
--   8. New accounts default to IDR as deal currency.
--
-- Idempotent — safe to re-run.
-- ============================================================

-- ============================================================
-- TYPES
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscription_status_enum') THEN
    CREATE TYPE subscription_status_enum AS ENUM (
      'trialing',   -- free trial of a paid plan
      'active',     -- paid, current_period_end in the future
      'past_due',   -- period ended, not renewed (limits fall back to free)
      'canceled',   -- owner canceled (limits fall back to free)
      'suspended'   -- blocked by the platform operator
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'invoice_status_enum') THEN
    CREATE TYPE invoice_status_enum AS ENUM ('pending', 'paid', 'failed', 'expired', 'canceled');
  END IF;
END $$;

-- ============================================================
-- PLANS
--
-- Limits: NULL means unlimited. Prices in whole Rupiah per month.
-- ============================================================
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9_-]{1,32}$'),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_monthly_idr BIGINT NOT NULL DEFAULT 0 CHECK (price_monthly_idr >= 0),
  max_members INTEGER CHECK (max_members IS NULL OR max_members >= 1),
  max_contacts INTEGER CHECK (max_contacts IS NULL OR max_contacts >= 0),
  max_broadcasts_per_month INTEGER CHECK (max_broadcasts_per_month IS NULL OR max_broadcasts_per_month >= 0),
  ai_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  api_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  -- Hidden plans can still be assigned by the platform admin (custom
  -- enterprise deals) but are not listed on /pricing nor purchasable.
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE plans ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON plans;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON plans
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "plans_select_all" ON plans;
CREATE POLICY "plans_select_all" ON plans FOR SELECT USING (TRUE);

-- Seed — edit prices freely afterwards (UPDATE plans SET …); ON
-- CONFLICT DO NOTHING keeps a re-run from overwriting your changes.
INSERT INTO plans (id, name, description, price_monthly_idr, max_members, max_contacts, max_broadcasts_per_month, ai_enabled, api_enabled, sort_order)
VALUES
  ('free',     'Free',     'Untuk mencoba: 1 pengguna, kontak terbatas.',              0,       1,    500,   2,    FALSE, FALSE, 0),
  ('starter',  'Starter',  'Untuk UMKM: tim kecil dengan broadcast rutin.',           149000,  3,    5000,  20,   FALSE, TRUE,  1),
  ('pro',      'Pro',      'Untuk tim sales & CS yang berkembang, termasuk AI.',      399000,  10,   25000, 100,  TRUE,  TRUE,  2),
  ('business', 'Business', 'Tanpa batas pengguna dan kontak untuk skala besar.',      999000,  NULL, NULL,  NULL, TRUE,  TRUE,  3)
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- ACCOUNT_SUBSCRIPTIONS
-- ============================================================
CREATE TABLE IF NOT EXISTS account_subscriptions (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON UPDATE CASCADE,
  status subscription_status_enum NOT NULL DEFAULT 'trialing',
  trial_ends_at TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  -- Free-text note from the platform operator (why suspended, deal
  -- terms…). Visible to the tenant's admins.
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_subscriptions_plan ON account_subscriptions(plan_id);

ALTER TABLE account_subscriptions ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON account_subscriptions;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON account_subscriptions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "account_subscriptions_select_members" ON account_subscriptions;
CREATE POLICY "account_subscriptions_select_members" ON account_subscriptions
  FOR SELECT USING (is_account_member(account_id, 'viewer'));
-- No INSERT / UPDATE / DELETE policies: tenants can never grant
-- themselves a plan. The service role bypasses RLS.

-- ============================================================
-- BILLING_INVOICES
-- ============================================================
CREATE TABLE IF NOT EXISTS billing_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON UPDATE CASCADE,
  months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 24),
  amount_idr BIGINT NOT NULL CHECK (amount_idr > 0),
  status invoice_status_enum NOT NULL DEFAULT 'pending',
  provider TEXT NOT NULL DEFAULT 'midtrans',
  -- Our order id, sent to the provider and echoed back in its
  -- notification. Unique so a replayed notification maps to one row.
  order_id TEXT NOT NULL UNIQUE,
  redirect_url TEXT,
  provider_status TEXT,
  payment_type TEXT,
  created_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ,
  raw_notification JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_account_created
  ON billing_invoices(account_id, created_at DESC);

ALTER TABLE billing_invoices ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON billing_invoices;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON billing_invoices
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "billing_invoices_select_admins" ON billing_invoices;
CREATE POLICY "billing_invoices_select_admins" ON billing_invoices
  FOR SELECT USING (is_account_member(account_id, 'admin'));

-- ============================================================
-- EFFECTIVE PLAN
--
-- The plan whose limits apply *now*:
--   trialing  + trial_ends_at in the future      → plan_id
--   active    + current_period_end in the future → plan_id
--               (NULL current_period_end = no expiry, e.g. a plan the
--               platform admin granted indefinitely)
--   anything else                                 → 'free'
-- A suspended account also resolves to 'free' for limits; the app
-- additionally blocks it entirely (see src/lib/billing).
-- ============================================================
CREATE OR REPLACE FUNCTION account_effective_plan_id(target_account_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT s.plan_id
      FROM account_subscriptions s
      WHERE s.account_id = target_account_id
        AND (
          (s.status = 'trialing' AND (s.trial_ends_at IS NULL OR s.trial_ends_at > NOW()))
          OR (s.status = 'active' AND (s.current_period_end IS NULL OR s.current_period_end > NOW()))
        )
    ),
    'free'
  );
$$;

ALTER FUNCTION account_effective_plan_id(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION account_effective_plan_id(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION account_effective_plan_id(UUID) TO authenticated, service_role;

-- ============================================================
-- LIMIT TRIGGERS
--
-- Errors use SQLSTATE 'P0001' with a stable message prefix
-- `plan_limit:<what>` so the client can map it to a translated
-- "upgrade your plan" message (src/lib/billing/limits.ts).
-- ============================================================
CREATE OR REPLACE FUNCTION enforce_plan_contact_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lim INTEGER;
  used BIGINT;
BEGIN
  -- Service-role writes (webhook, API key path) are never blocked.
  IF auth.uid() IS NULL OR NEW.account_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.max_contacts INTO lim
  FROM plans p
  WHERE p.id = account_effective_plan_id(NEW.account_id);

  IF lim IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO used FROM contacts WHERE account_id = NEW.account_id;
  IF used >= lim THEN
    RAISE EXCEPTION 'plan_limit:contacts' USING HINT = lim::TEXT;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_plan_contact_limit ON contacts;
CREATE TRIGGER enforce_plan_contact_limit BEFORE INSERT ON contacts
  FOR EACH ROW EXECUTE FUNCTION enforce_plan_contact_limit();

CREATE OR REPLACE FUNCTION enforce_plan_broadcast_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lim INTEGER;
  used BIGINT;
BEGIN
  IF auth.uid() IS NULL OR NEW.account_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.max_broadcasts_per_month INTO lim
  FROM plans p
  WHERE p.id = account_effective_plan_id(NEW.account_id);

  IF lim IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO used
  FROM broadcasts
  WHERE account_id = NEW.account_id
    AND created_at >= date_trunc('month', NOW());
  IF used >= lim THEN
    RAISE EXCEPTION 'plan_limit:broadcasts' USING HINT = lim::TEXT;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_plan_broadcast_limit ON broadcasts;
CREATE TRIGGER enforce_plan_broadcast_limit BEFORE INSERT ON broadcasts
  FOR EACH ROW EXECUTE FUNCTION enforce_plan_broadcast_limit();

-- Member limit: checked when a profile JOINS an account (invitation
-- redemption moves profiles.account_id). The invite-creation API also
-- checks up front so admins get the message before sending a link.
CREATE OR REPLACE FUNCTION enforce_plan_member_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lim INTEGER;
  used BIGINT;
BEGIN
  IF NEW.account_id IS NULL OR NEW.account_id IS NOT DISTINCT FROM OLD.account_id THEN
    RETURN NEW;
  END IF;
  -- An account's very first member (its owner, at signup) is always
  -- allowed — the subscription row may not even exist yet.
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE account_id = NEW.account_id AND user_id <> NEW.user_id) THEN
    RETURN NEW;
  END IF;

  SELECT p.max_members INTO lim
  FROM plans p
  WHERE p.id = account_effective_plan_id(NEW.account_id);

  IF lim IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO used FROM profiles WHERE account_id = NEW.account_id AND user_id <> NEW.user_id;
  IF used >= lim THEN
    RAISE EXCEPTION 'plan_limit:members' USING HINT = lim::TEXT;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_plan_member_limit ON profiles;
CREATE TRIGGER enforce_plan_member_limit BEFORE UPDATE OF account_id ON profiles
  FOR EACH ROW EXECUTE FUNCTION enforce_plan_member_limit();

-- ============================================================
-- PAYMENT APPLICATION
--
-- Idempotent: a second call for an already-paid invoice returns FALSE
-- and changes nothing. Extends from the later of NOW() and the current
-- period end when renewing the same plan, so paying early never loses
-- days; switching plans starts the new period now.
-- ============================================================
CREATE OR REPLACE FUNCTION apply_paid_invoice(
  target_invoice_id UUID,
  p_provider_status TEXT DEFAULT NULL,
  p_payment_type TEXT DEFAULT NULL,
  p_raw JSONB DEFAULT NULL
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inv billing_invoices%ROWTYPE;
  sub account_subscriptions%ROWTYPE;
  base TIMESTAMPTZ;
BEGIN
  SELECT * INTO inv FROM billing_invoices WHERE id = target_invoice_id FOR UPDATE;
  IF NOT FOUND OR inv.status = 'paid' THEN
    RETURN FALSE;
  END IF;

  UPDATE billing_invoices
  SET status = 'paid',
      paid_at = NOW(),
      provider_status = COALESCE(p_provider_status, provider_status),
      payment_type = COALESCE(p_payment_type, payment_type),
      raw_notification = COALESCE(p_raw, raw_notification)
  WHERE id = inv.id;

  SELECT * INTO sub FROM account_subscriptions WHERE account_id = inv.account_id FOR UPDATE;

  IF FOUND AND sub.plan_id = inv.plan_id AND sub.status = 'active'
     AND sub.current_period_end IS NOT NULL AND sub.current_period_end > NOW() THEN
    base := sub.current_period_end;
  ELSE
    base := NOW();
  END IF;

  INSERT INTO account_subscriptions (account_id, plan_id, status, current_period_end)
  VALUES (inv.account_id, inv.plan_id, 'active', base + make_interval(months => inv.months))
  ON CONFLICT (account_id) DO UPDATE
    SET plan_id = EXCLUDED.plan_id,
        -- Never lift a platform suspension through a payment.
        status = CASE WHEN account_subscriptions.status = 'suspended'
                      THEN account_subscriptions.status ELSE 'active' END,
        current_period_end = EXCLUDED.current_period_end;

  RETURN TRUE;
END;
$$;

ALTER FUNCTION apply_paid_invoice(UUID, TEXT, TEXT, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION apply_paid_invoice(UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION apply_paid_invoice(UUID, TEXT, TEXT, JSONB) TO service_role;

-- ============================================================
-- TRIAL ON NEW ACCOUNTS + BACKFILL
--
-- Trial plan / length are read from a tiny settings row so operators
-- can change them without a migration:
--   UPDATE billing_settings SET trial_plan_id = 'starter', trial_days = 7;
-- trial_days = 0 starts new accounts on the free plan directly.
-- ============================================================
CREATE TABLE IF NOT EXISTS billing_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  trial_plan_id TEXT NOT NULL DEFAULT 'pro' REFERENCES plans(id) ON UPDATE CASCADE,
  trial_days INTEGER NOT NULL DEFAULT 14 CHECK (trial_days BETWEEN 0 AND 365)
);
ALTER TABLE billing_settings ENABLE ROW LEVEL SECURITY;
-- Public read: the /pricing page shows the trial length. Nothing secret.
DROP POLICY IF EXISTS "billing_settings_select_all" ON billing_settings;
CREATE POLICY "billing_settings_select_all" ON billing_settings FOR SELECT USING (TRUE);
INSERT INTO billing_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION create_initial_subscription()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cfg billing_settings%ROWTYPE;
BEGIN
  SELECT * INTO cfg FROM billing_settings WHERE id;
  IF NOT FOUND OR cfg.trial_days = 0 THEN
    INSERT INTO account_subscriptions (account_id, plan_id, status)
    VALUES (NEW.id, 'free', 'active')
    ON CONFLICT (account_id) DO NOTHING;
  ELSE
    INSERT INTO account_subscriptions (account_id, plan_id, status, trial_ends_at)
    VALUES (NEW.id, cfg.trial_plan_id, 'trialing', NOW() + make_interval(days => cfg.trial_days))
    ON CONFLICT (account_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS create_initial_subscription ON accounts;
CREATE TRIGGER create_initial_subscription AFTER INSERT ON accounts
  FOR EACH ROW EXECUTE FUNCTION create_initial_subscription();

-- Existing accounts (an install upgrading to SaaS): give each the same
-- trial a new signup would get, counted from today.
INSERT INTO account_subscriptions (account_id, plan_id, status, trial_ends_at)
SELECT a.id, cfg.trial_plan_id, 'trialing', NOW() + make_interval(days => GREATEST(cfg.trial_days, 1))
FROM accounts a
CROSS JOIN billing_settings cfg
ON CONFLICT (account_id) DO NOTHING;

-- ============================================================
-- CURRENCY DEFAULT
-- ============================================================
ALTER TABLE accounts ALTER COLUMN default_currency SET DEFAULT 'IDR';

-- ============================================================
-- redeem_invitation — redefined from 047 with the billing tables
-- added to the "old account has data" check (the function deletes the
-- joiner's personal account). The auto-created trial subscription is
-- not data; a paid plan or any invoice is. Joining also passes through
-- the member-limit trigger above (plan_limit:members).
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
