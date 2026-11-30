/**
 * Brand — the product name shown to users.
 *
 * Set NEXT_PUBLIC_APP_NAME (inlined at build time) to rebrand the whole
 * UI without touching the message catalogues: every literal "wacrm" in
 * a catalogue string is swapped for the configured name when the
 * catalogue is loaded (see `brandMessages`). Storage keys, API key
 * prefixes and webhook header names deliberately keep "wacrm" — they
 * are wire/storage identifiers, and changing them would break existing
 * integrations and saved browser settings.
 */

export const DEFAULT_APP_NAME = 'wacrm';

export function appName(): string {
  const raw = process.env.NEXT_PUBLIC_APP_NAME?.trim();
  return raw ? raw : DEFAULT_APP_NAME;
}

/** Contact address shown on the public pages (landing, pricing). */
export function supportEmail(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();
  return raw ? raw : null;
}

/**
 * Deep-copy a message catalogue replacing the brand token. ICU-safe:
 * the brand name is inserted as literal text, so any `{`, `}`, `'` or
 * `<` it contains is stripped rather than allowed to change how a
 * message parses.
 */
export function brandMessages<T>(messages: T, name: string = appName()): T {
  if (name === DEFAULT_APP_NAME) return messages;
  const safe = name.replace(/[{}'<>#]/g, '').trim() || DEFAULT_APP_NAME;
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') return node.replace(/\bwacrm\b/g, safe);
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node)) out[k] = walk(v);
      return out;
    }
    return node;
  };
  return walk(messages) as T;
}
