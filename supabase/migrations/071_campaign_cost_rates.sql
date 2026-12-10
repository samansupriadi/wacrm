-- ============================================================
-- 071_campaign_cost_rates
--
-- Per-account WhatsApp template rate card for the campaign cost
-- report (Reports → Campaigns). Meta bills each delivered template
-- message by its category; the defaults are Meta's published IDR
-- per-message rates for Indonesia and can be edited by admins, since
-- Meta revises them and BSPs add their own margin.
--
-- No new table: these are plain columns on `accounts`, so the existing
-- `accounts_update` policy (admin+) already governs who may change them.
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS wa_rate_currency TEXT NOT NULL DEFAULT 'IDR',
  ADD COLUMN IF NOT EXISTS wa_rate_marketing NUMERIC(14, 4) NOT NULL DEFAULT 586.33,
  ADD COLUMN IF NOT EXISTS wa_rate_utility NUMERIC(14, 4) NOT NULL DEFAULT 356.65,
  ADD COLUMN IF NOT EXISTS wa_rate_authentication NUMERIC(14, 4) NOT NULL DEFAULT 356.65;

ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_wa_rates_valid;
ALTER TABLE accounts ADD CONSTRAINT accounts_wa_rates_valid CHECK (
  wa_rate_currency ~ '^[A-Z]{3}$'
  AND wa_rate_marketing >= 0
  AND wa_rate_utility >= 0
  AND wa_rate_authentication >= 0
);
