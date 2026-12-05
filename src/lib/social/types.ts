// ============================================================
// Social publishing — shared types and pure validation (no I/O), so
// the dashboard, the public API and the scheduler agree on what a
// publishable post is.
// ============================================================

export const SOCIAL_PLATFORMS = ['facebook', 'instagram', 'telegram'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export type PostStatus =
  'draft' | 'scheduled' | 'publishing' | 'published' | 'partial' | 'failed';

export type ResultStatus = 'processing' | 'published' | 'failed';

export interface PostMedia {
  url: string;
  kind: 'image' | 'video';
  /** MIME type when known (library assets); Instagram needs JPEG. */
  mime?: string | null;
  name?: string | null;
}

export interface SocialAccountSummary {
  id: string;
  platform: SocialPlatform;
  external_id: string;
  name: string;
  username: string | null;
}

export const MAX_CAPTION = 5000;
export const MAX_MEDIA = 10;
export const INSTAGRAM_MAX_CAPTION = 2200;
export const TELEGRAM_MAX_TEXT = 4096;
export const TELEGRAM_MAX_MEDIA_CAPTION = 1024;

/** Issue codes map to i18n keys under `Social.issues.*`. */
export type PostIssue =
  | 'captionTooLong'
  | 'tooManyMedia'
  | 'badMedia'
  | 'empty'
  | 'noTargets'
  | 'instagramNeedsMedia'
  | 'instagramJpegOnly'
  | 'instagramCaptionTooLong'
  | 'instagramOneVideo'
  | 'facebookOneVideo'
  | 'telegramTextTooLong';

export interface IssueWithPlatform {
  issue: PostIssue;
  platform?: SocialPlatform;
}

const isHttpUrl = (u: unknown): u is string => {
  if (typeof u !== 'string' || u.length > 2048) return false;
  try {
    const p = new URL(u);
    return p.protocol === 'https:' || p.protocol === 'http:';
  } catch {
    return false;
  }
};

/** Parse untrusted media input. Returns null when any entry is invalid. */
export function parseMedia(raw: unknown): PostMedia[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: PostMedia[] = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') return null;
    const r = m as Record<string, unknown>;
    if (!isHttpUrl(r.url)) return null;
    if (r.kind !== 'image' && r.kind !== 'video') return null;
    out.push({
      url: r.url,
      kind: r.kind,
      mime: typeof r.mime === 'string' ? r.mime.slice(0, 100) : null,
      name: typeof r.name === 'string' ? r.name.slice(0, 200) : null,
    });
  }
  return out;
}

const looksJpeg = (m: PostMedia) =>
  m.mime
    ? m.mime === 'image/jpeg'
    : /\.(jpe?g)(\?|#|$)/i.test(new URL(m.url).pathname);

/**
 * Everything wrong with a post for the chosen platforms. An empty list
 * means it can be published. `requireTargets` is false for drafts.
 */
export function validatePost(
  input: { caption: string; media: PostMedia[]; platforms: SocialPlatform[] },
  { requireTargets }: { requireTargets: boolean }
): IssueWithPlatform[] {
  const issues: IssueWithPlatform[] = [];
  const { caption, media, platforms } = input;
  const videos = media.filter((m) => m.kind === 'video').length;

  if (caption.length > MAX_CAPTION) issues.push({ issue: 'captionTooLong' });
  if (media.length > MAX_MEDIA) issues.push({ issue: 'tooManyMedia' });
  if (!caption.trim() && media.length === 0) issues.push({ issue: 'empty' });
  if (requireTargets && platforms.length === 0)
    issues.push({ issue: 'noTargets' });

  const has = (p: SocialPlatform) => platforms.includes(p);
  if (has('instagram')) {
    const platform = 'instagram' as const;
    if (media.length === 0)
      issues.push({ issue: 'instagramNeedsMedia', platform });
    if (videos > 0 && media.length > 1)
      issues.push({ issue: 'instagramOneVideo', platform });
    if (media.some((m) => m.kind === 'image' && !looksJpeg(m)))
      issues.push({ issue: 'instagramJpegOnly', platform });
    if (caption.length > INSTAGRAM_MAX_CAPTION)
      issues.push({ issue: 'instagramCaptionTooLong', platform });
  }
  if (has('facebook') && videos > 0 && media.length > 1) {
    issues.push({ issue: 'facebookOneVideo', platform: 'facebook' });
  }
  if (
    has('telegram') &&
    media.length === 0 &&
    caption.length > TELEGRAM_MAX_TEXT
  ) {
    issues.push({ issue: 'telegramTextTooLong', platform: 'telegram' });
  }
  return issues;
}

/** Overall post status from its per-target results. */
export function rollUpStatus(
  results: { status: ResultStatus }[],
  targetCount: number
): PostStatus {
  if (results.some((r) => r.status === 'processing')) return 'publishing';
  if (results.length < targetCount) return 'publishing';
  const ok = results.filter((r) => r.status === 'published').length;
  if (ok === results.length) return 'published';
  return ok === 0 ? 'failed' : 'partial';
}

/** Telegram bot tokens look like `123456789:AA…` (35 chars after colon). */
export function isTelegramBotToken(v: unknown): v is string {
  return (
    typeof v === 'string' && /^[0-9]{5,15}:[A-Za-z0-9_-]{30,50}$/.test(v.trim())
  );
}

/** `@channelname` or a numeric chat id (negative for channels/groups). */
export function normalizeTelegramChat(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/^https?:\/\/t\.me\//i, '@');
  if (/^-?[0-9]{1,20}$/.test(s)) return s;
  if (/^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(s))
    return s.startsWith('@') ? s : `@${s}`;
  return null;
}
