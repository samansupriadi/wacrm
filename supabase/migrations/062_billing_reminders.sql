-- ============================================================
-- 062_billing_reminders
--
-- Bookkeeping for the billing reminder emails sent by
-- GET /api/billing/cron (src/lib/billing/reminders.ts):
--
--   reminder_sent_for — the trial_ends_at / current_period_end value the
--                       "ends in N days" email was sent for.
--   expired_sent_for  — the end date the "your plan has ended" email was
--                       sent for.
--
-- Storing the END DATE (not a boolean) makes each email fire once per
-- billing cycle without any reset step: a renewal moves the end date,
-- so the next cycle compares unequal and is eligible again.
--
-- Written only by the service role (no tenant-facing policy change).
-- Also adds a seller-facing invoice number for PDF invoices.
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE account_subscriptions
  ADD COLUMN IF NOT EXISTS reminder_sent_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expired_sent_for TIMESTAMPTZ;

-- Sequential, human-readable invoice numbers (INV-2026-000123) assigned
-- when an invoice is paid. A sequence keeps numbers gap-tolerant but
-- strictly increasing, which is what Indonesian bookkeeping expects.
CREATE SEQUENCE IF NOT EXISTS billing_invoice_number_seq;

ALTER TABLE billing_invoices
  ADD COLUMN IF NOT EXISTS invoice_number TEXT UNIQUE;

CREATE OR REPLACE FUNCTION assign_invoice_number()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'paid' AND NEW.invoice_number IS NULL THEN
    NEW.invoice_number :=
      'INV-' || to_char(COALESCE(NEW.paid_at, NOW()) AT TIME ZONE 'Asia/Jakarta', 'YYYY') || '-' ||
      lpad(nextval('billing_invoice_number_seq')::TEXT, 6, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS assign_invoice_number ON billing_invoices;
CREATE TRIGGER assign_invoice_number BEFORE INSERT OR UPDATE OF status ON billing_invoices
  FOR EACH ROW EXECUTE FUNCTION assign_invoice_number();

-- Backfill invoices that were paid before this migration.
UPDATE billing_invoices SET status = status
WHERE status = 'paid' AND invoice_number IS NULL;
