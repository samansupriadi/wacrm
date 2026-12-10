import { INBOX_FILTERS, type InboxFilter } from './inbox-filters';

/** Saved inbox view (migration 078): one user's named filter combination. */
export interface SavedViewFilters {
  filter: InboxFilter;
  tagIds: string[];
  company: string | null;
  /** Division id, "none" (no division) or null (all). */
  division: string | null;
}

export interface SavedView {
  id: string;
  name: string;
  filters: SavedViewFilters;
}

export const VIEWS_MAX = 20;
export const VIEW_NAME_MAX = 60;
const TAGS_MAX = 20;
const COMPANY_MAX = 200;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const EMPTY_VIEW_FILTERS: SavedViewFilters = {
  filter: 'all',
  tagIds: [],
  company: null,
  division: null,
};

/**
 * Lenient read of a stored `filters` JSON: unknown or bad fields fall
 * back to "no filter" so an old or hand-edited row never breaks the inbox.
 */
export function normalizeViewFilters(raw: unknown): SavedViewFilters {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const filter = (INBOX_FILTERS as readonly string[]).includes(o.filter as string)
    ? (o.filter as InboxFilter)
    : 'all';
  const tagIds = Array.isArray(o.tagIds)
    ? [...new Set(o.tagIds.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v)))].slice(0, TAGS_MAX)
    : [];
  const company =
    typeof o.company === 'string' && o.company.trim() ? o.company.trim().slice(0, COMPANY_MAX) : null;
  const division =
    o.division === 'none' || (typeof o.division === 'string' && UUID_RE.test(o.division))
      ? (o.division as string)
      : null;
  return { filter, tagIds, company, division };
}

export type ViewInputError = 'name_required' | 'name_too_long' | 'invalid_filters';

/** Strict check of a POST body `{ name, filters }`. */
export function parseViewInput(
  body: unknown,
): { ok: true; value: { name: string; filters: SavedViewFilters } } | { ok: false; error: ViewInputError } {
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  if (!o) return { ok: false, error: 'invalid_filters' };
  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name) return { ok: false, error: 'name_required' };
  if (name.length > VIEW_NAME_MAX) return { ok: false, error: 'name_too_long' };
  if (!o.filters || typeof o.filters !== 'object' || Array.isArray(o.filters)) {
    return { ok: false, error: 'invalid_filters' };
  }
  return { ok: true, value: { name, filters: normalizeViewFilters(o.filters) } };
}

/** True when the current filters equal a saved view's (tag order ignored). */
export function sameViewFilters(a: SavedViewFilters, b: SavedViewFilters): boolean {
  if (a.filter !== b.filter || a.company !== b.company || a.division !== b.division) return false;
  if (a.tagIds.length !== b.tagIds.length) return false;
  const set = new Set(a.tagIds);
  return b.tagIds.every((id) => set.has(id));
}
