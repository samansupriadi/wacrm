// ============================================================
// Affiliate program (migration 064) — shared helpers.
// ============================================================

import { randomInt } from 'node:crypto';

export {
  REFERRAL_COOKIE,
  REFERRAL_CODE_RE,
  normalizeReferralCode,
} from './referral';

export interface AffiliateSettings {
  is_enabled: boolean;
  commission_percent: number;
  recurring_months: number;
  hold_days: number;
  min_payout_idr: number;
}

export const AFFILIATE_SETTINGS_COLUMNS =
  'is_enabled, commission_percent, recurring_months, hold_days, min_payout_idr';

/**
 * Readable code from the account name: up to 6 ASCII letters/digits
 * plus 4 random digits, e.g. "TOKOMA4821". Falls back to "REF" when the
 * name has no usable characters.
 */
export function generateReferralCode(
  accountName: string,
  rand: () => number = () => randomInt(0, 10_000)
): string {
  const base =
    accountName
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase()
      .slice(0, 6) || 'REF';
  return `${base}${String(rand()).padStart(4, '0')}`;
}

/** Map the RAISEs of request_affiliate_payout to message keys. */
export function payoutErrorKey(
  err: unknown
): 'bankMissing' | 'openRequest' | 'belowMinimum' | null {
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message: unknown }).message)
      : '';
  if (msg.includes('affiliate:bank_missing')) return 'bankMissing';
  if (msg.includes('affiliate:open_request')) return 'openRequest';
  if (msg.includes('affiliate:below_minimum')) return 'belowMinimum';
  return null;
}

export interface BankDetails {
  bank_name: string;
  bank_account_number: string;
  bank_account_holder: string;
}

export function parseBankDetails(
  raw: unknown
): { ok: true; value: BankDetails } | { ok: false } {
  if (!raw || typeof raw !== 'object') return { ok: false };
  const b = raw as Record<string, unknown>;
  const name = typeof b.bank_name === 'string' ? b.bank_name.trim() : '';
  const number =
    typeof b.bank_account_number === 'string'
      ? b.bank_account_number.trim()
      : '';
  const holder =
    typeof b.bank_account_holder === 'string'
      ? b.bank_account_holder.trim()
      : '';
  if (!name || name.length > 60) return { ok: false };
  if (!/^[0-9 -]{4,34}$/.test(number)) return { ok: false };
  if (!holder || holder.length > 100) return { ok: false };
  return {
    ok: true,
    value: {
      bank_name: name,
      bank_account_number: number,
      bank_account_holder: holder,
    },
  };
}
