import { isUuid } from '@/lib/api/v1/pagination';

/** Mirrors migration 075's CHECK on divisions.name. */
export const DIVISION_NAME_MAX = 80;
/** Most members one PUT may set; accounts are far smaller. */
export const DIVISION_MEMBERS_MAX = 500;

export type DivisionInputError = 'invalid_body' | 'name_required' | 'name_too_long' | 'invalid_mask';

export interface DivisionInput {
  name?: string;
  mask_contacts?: boolean;
}

export function parseDivisionInput(
  body: unknown,
  { partial }: { partial: boolean },
): { ok: true; value: DivisionInput } | { ok: false; error: DivisionInputError } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'invalid_body' };
  }
  const raw = body as Record<string, unknown>;
  const value: DivisionInput = {};

  if (!partial || 'name' in raw) {
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) return { ok: false, error: 'name_required' };
    if (name.length > DIVISION_NAME_MAX) return { ok: false, error: 'name_too_long' };
    value.name = name;
  }
  if ('mask_contacts' in raw) {
    if (typeof raw.mask_contacts !== 'boolean') return { ok: false, error: 'invalid_mask' };
    value.mask_contacts = raw.mask_contacts;
  }
  return { ok: true, value };
}

/** Accepts `{ user_ids: string[] }` (may be empty: clears the division). */
export function parseMemberIds(
  body: unknown,
): { ok: true; ids: string[] } | { ok: false; error: 'invalid_members' } {
  const raw =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>).user_ids
      : undefined;
  if (!Array.isArray(raw) || raw.length > DIVISION_MEMBERS_MAX) {
    return { ok: false, error: 'invalid_members' };
  }
  if (!raw.every((v) => typeof v === 'string' && isUuid(v))) {
    return { ok: false, error: 'invalid_members' };
  }
  return { ok: true, ids: [...new Set(raw as string[])] };
}
