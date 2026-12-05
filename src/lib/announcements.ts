// Platform announcements (migration 063) — shared validation for the
// admin API and the shape the dashboard banner reads.

export type AnnouncementLevel = 'info' | 'warning' | 'success';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  link_url: string | null;
  link_label: string | null;
  level: AnnouncementLevel;
  is_active: boolean;
  starts_at: string;
  ends_at: string | null;
  created_at: string;
}

export const ANNOUNCEMENT_COLUMNS =
  'id, title, body, link_url, link_label, level, is_active, starts_at, ends_at, created_at';

const LEVELS: readonly AnnouncementLevel[] = ['info', 'warning', 'success'];

export type AnnouncementInput = Partial<
  Pick<
    Announcement,
    | 'title'
    | 'body'
    | 'link_url'
    | 'link_label'
    | 'level'
    | 'is_active'
    | 'starts_at'
    | 'ends_at'
  >
>;

/**
 * Validate a create/update body. Returns the cleaned fields, or an
 * error message naming the bad field. `partial` allows omitting fields
 * (PATCH); otherwise `title` is required.
 */
export function parseAnnouncementInput(
  raw: unknown,
  { partial }: { partial: boolean }
): { ok: true; value: AnnouncementInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object')
    return { ok: false, error: 'Invalid body' };
  const b = raw as Record<string, unknown>;
  const out: AnnouncementInput = {};

  if (b.title !== undefined) {
    if (
      typeof b.title !== 'string' ||
      !b.title.trim() ||
      b.title.length > 160
    ) {
      return { ok: false, error: 'Invalid title' };
    }
    out.title = b.title.trim();
  } else if (!partial) {
    return { ok: false, error: 'Title is required' };
  }
  if (b.body !== undefined) {
    if (typeof b.body !== 'string' || b.body.length > 1000)
      return { ok: false, error: 'Invalid body text' };
    out.body = b.body.trim();
  }
  if (b.link_url !== undefined) {
    if (b.link_url === null || b.link_url === '') out.link_url = null;
    else if (
      typeof b.link_url === 'string' &&
      /^(https?:\/\/|\/)/.test(b.link_url.trim()) &&
      b.link_url.length <= 500
    ) {
      out.link_url = b.link_url.trim();
    } else return { ok: false, error: 'Link must start with https:// or /' };
  }
  if (b.link_label !== undefined) {
    if (b.link_label === null || b.link_label === '') out.link_label = null;
    else if (typeof b.link_label === 'string' && b.link_label.length <= 60)
      out.link_label = b.link_label.trim();
    else return { ok: false, error: 'Invalid link label' };
  }
  if (b.level !== undefined) {
    if (!LEVELS.includes(b.level as AnnouncementLevel))
      return { ok: false, error: 'Invalid level' };
    out.level = b.level as AnnouncementLevel;
  }
  if (b.is_active !== undefined) {
    if (typeof b.is_active !== 'boolean')
      return { ok: false, error: 'Invalid is_active' };
    out.is_active = b.is_active;
  }
  for (const key of ['starts_at', 'ends_at'] as const) {
    const v = b[key];
    if (v === undefined) continue;
    if ((v === null || v === '') && key === 'ends_at') {
      out.ends_at = null;
      continue;
    }
    if (typeof v !== 'string' || Number.isNaN(Date.parse(v)))
      return { ok: false, error: `Invalid ${key}` };
    out[key] = new Date(v).toISOString();
  }
  if (
    out.starts_at &&
    out.ends_at &&
    Date.parse(out.ends_at) <= Date.parse(out.starts_at)
  ) {
    return { ok: false, error: 'End must be after start' };
  }
  return { ok: true, value: out };
}
