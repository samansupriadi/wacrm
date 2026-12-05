// Client-safe referral helpers (no Node APIs): the ?ref= cookie used to
// attribute a signup to an affiliate (migration 064).

export const REFERRAL_COOKIE = 'wacrm_ref';
export const REFERRAL_COOKIE_DAYS = 60;
export const REFERRAL_CODE_RE = /^[A-Z0-9]{4,16}$/;

/** Normalise user input / URL param into a code, or null if invalid. */
export function normalizeReferralCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return REFERRAL_CODE_RE.test(code) ? code : null;
}

/** Remember `code` for REFERRAL_COOKIE_DAYS (first touch wins). */
export function rememberReferral(code: string): void {
  if (readReferral()) return;
  const maxAge = REFERRAL_COOKIE_DAYS * 86_400;
  document.cookie = `${REFERRAL_COOKIE}=${encodeURIComponent(code)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`;
}

export function readReferral(): string | null {
  const m = document.cookie.match(
    new RegExp(`(?:^|; )${REFERRAL_COOKIE}=([^;]*)`)
  );
  return m ? normalizeReferralCode(decodeURIComponent(m[1])) : null;
}
