// ============================================================
// Meta WhatsApp Embedded Signup — server side.
//
// The browser runs Meta's popup (FB.login with a WhatsApp Embedded
// Signup configuration) and hands us three things:
//   - `code`            — short-lived OAuth code (from FB.login)
//   - `phone_number_id` — chosen/created number (from the
//   - `waba_id`           WA_EMBEDDED_SIGNUP postMessage event)
// We exchange the code for a business integration token with the
// app secret, then reuse the normal config-save path (verify number,
// subscribe app to WABA, register number).
//
// Env
//   NEXT_PUBLIC_META_APP_ID                    — Meta App ID (public)
//   NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID — "Configuration ID" from
//        Meta App → Facebook Login for Business → Configurations
//   META_APP_SECRET — the app's secret (first entry when several are
//        listed for multi-app webhook verification)
//
// Docs: https://developers.facebook.com/docs/whatsapp/embedded-signup
// ============================================================

import { randomInt } from 'node:crypto';

const GRAPH = 'https://graph.facebook.com/v21.0';

export interface EmbeddedSignupConfig {
  appId: string;
  appSecret: string;
}

/** Server config, or null when Embedded Signup isn't set up. */
export function embeddedSignupServerConfig(): EmbeddedSignupConfig | null {
  const appId = (
    process.env.NEXT_PUBLIC_META_APP_ID ??
    process.env.META_APP_ID ??
    ''
  ).trim();
  const appSecret =
    (process.env.META_APP_SECRET ?? '').split(',')[0]?.trim() ?? '';
  const configId =
    process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID?.trim();
  if (!appId || !appSecret || !configId) return null;
  return { appId, appSecret };
}

/** Exchange the FB.login `code` for a business integration access token. */
export async function exchangeCodeForToken(
  cfg: EmbeddedSignupConfig,
  code: string,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const url = new URL(`${GRAPH}/oauth/access_token`);
  url.searchParams.set('client_id', cfg.appId);
  url.searchParams.set('client_secret', cfg.appSecret);
  url.searchParams.set('code', code);
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  const body = (await res.json().catch(() => null)) as {
    access_token?: string;
    error?: { message?: string };
  } | null;
  if (!res.ok || !body?.access_token) {
    throw new Error(
      body?.error?.message ?? `token exchange failed (HTTP ${res.status})`
    );
  }
  return body.access_token;
}

/**
 * Two-step verification PIN for registering a brand-new number. The
 * number did not have one (Embedded Signup just created/migrated it),
 * so registering sets it; the PIN is shown to the admin once.
 */
export function generateRegistrationPin(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Same rule the manual form applies: Meta ids are digit strings. */
export function isMetaId(v: unknown): v is string {
  return typeof v === 'string' && /^\d{5,25}$/.test(v);
}
