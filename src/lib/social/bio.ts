// ============================================================
// Link in bio — validation shared by the editor API and the public
// page. One page per account at /l/<slug>.
// ============================================================

export const BIO_THEMES = [
  'violet',
  'emerald',
  'rose',
  'amber',
  'slate',
] as const;
export type BioTheme = (typeof BIO_THEMES)[number];

export const BIO_MAX_LINKS = 30;
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const LINK_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export interface BioLink {
  id: string;
  title: string;
  url: string;
}

export interface BioPageInput {
  slug: string;
  title: string;
  bio: string;
  avatar_url: string | null;
  theme: BioTheme;
  links: BioLink[];
  whatsapp_number: string | null;
  whatsapp_text: string;
  published: boolean;
}

export type BioIssue =
  | 'badRequest'
  | 'slugInvalid'
  | 'titleRequired'
  | 'linkInvalid'
  | 'tooManyLinks'
  | 'avatarInvalid'
  | 'whatsappInvalid';

/** http(s) only — blocks javascript:/data: links on a public page. */
export function isSafeUrl(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 2048) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Lowercase, dash-separated slug suggestion from a name. */
export function slugify(name: string): string {
  const s = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return s.length >= 3 ? s : `${s || 'toko'}-link`.slice(0, 40);
}

/** Indonesian-friendly: 08… → 628…; digits only. */
export function normalizeWhatsapp(v: unknown): string | null | false {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string') return false;
  let d = v.replace(/[\s()+.-]/g, '');
  if (d.startsWith('0')) d = `62${d.slice(1)}`;
  return /^[0-9]{8,15}$/.test(d) ? d : false;
}

export function parseBioInput(
  raw: unknown
): { ok: true; value: BioPageInput } | { ok: false; error: BioIssue } {
  if (!raw || typeof raw !== 'object')
    return { ok: false, error: 'badRequest' };
  const r = raw as Record<string, unknown>;

  const slug = typeof r.slug === 'string' ? r.slug.trim().toLowerCase() : '';
  if (!SLUG_RE.test(slug) || slug.includes('--'))
    return { ok: false, error: 'slugInvalid' };

  const title = typeof r.title === 'string' ? r.title.trim().slice(0, 80) : '';
  if (!title) return { ok: false, error: 'titleRequired' };
  const bio = typeof r.bio === 'string' ? r.bio.trim().slice(0, 300) : '';

  let avatar_url: string | null = null;
  if (r.avatar_url) {
    if (!isSafeUrl(r.avatar_url)) return { ok: false, error: 'avatarInvalid' };
    avatar_url = r.avatar_url;
  }

  const theme = BIO_THEMES.includes(r.theme as BioTheme)
    ? (r.theme as BioTheme)
    : 'violet';

  if (!Array.isArray(r.links)) return { ok: false, error: 'badRequest' };
  if (r.links.length > BIO_MAX_LINKS)
    return { ok: false, error: 'tooManyLinks' };
  const links: BioLink[] = [];
  const seen = new Set<string>();
  for (const l of r.links) {
    const o = (l ?? {}) as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id : '';
    const lt = typeof o.title === 'string' ? o.title.trim().slice(0, 80) : '';
    if (
      !LINK_ID_RE.test(id) ||
      id === 'whatsapp' ||
      seen.has(id) ||
      !lt ||
      !isSafeUrl(o.url)
    ) {
      return { ok: false, error: 'linkInvalid' };
    }
    seen.add(id);
    links.push({ id, title: lt, url: o.url });
  }

  const wa = normalizeWhatsapp(r.whatsapp_number);
  if (wa === false) return { ok: false, error: 'whatsappInvalid' };
  const whatsapp_text =
    typeof r.whatsapp_text === 'string'
      ? r.whatsapp_text.trim().slice(0, 300)
      : '';

  return {
    ok: true,
    value: {
      slug,
      title,
      bio,
      avatar_url,
      theme,
      links,
      whatsapp_number: wa,
      whatsapp_text,
      published: r.published === true,
    },
  };
}

export function whatsappHref(number: string, text: string): string {
  const q = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${number}${q}`;
}
