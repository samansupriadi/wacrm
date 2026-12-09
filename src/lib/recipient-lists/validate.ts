import { isUuid } from '@/lib/api/v1/pagination';

/** Limits mirrored from migration 070's CHECK constraints. */
export const LIST_NAME_MAX = 100;
export const LIST_DESCRIPTION_MAX = 500;
/** Most contact ids one add/remove request may carry; the UI chunks. */
export const MEMBER_BATCH_MAX = 1000;

export type ListInputError = 'name_required' | 'name_too_long' | 'description_too_long' | 'invalid_body';

export interface ListInput {
  name?: string;
  description?: string;
}

/**
 * Validates a create (`partial: false`, name required) or update
 * (`partial: true`, only fields present are checked) payload.
 */
export function parseListInput(
  body: unknown,
  { partial }: { partial: boolean },
): { ok: true; value: ListInput } | { ok: false; error: ListInputError } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'invalid_body' };
  }
  const raw = body as Record<string, unknown>;
  const value: ListInput = {};

  if (!partial || 'name' in raw) {
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) return { ok: false, error: 'name_required' };
    if (name.length > LIST_NAME_MAX) return { ok: false, error: 'name_too_long' };
    value.name = name;
  }

  if ('description' in raw) {
    const description = typeof raw.description === 'string' ? raw.description.trim() : '';
    if (description.length > LIST_DESCRIPTION_MAX) {
      return { ok: false, error: 'description_too_long' };
    }
    value.description = description;
  }

  return { ok: true, value };
}

export type ContactIdsError = 'contact_ids_required' | 'too_many_contact_ids';

/** Accepts `{ contact_ids: string[] }`; drops non-UUIDs and duplicates. */
export function parseContactIds(
  body: unknown,
): { ok: true; ids: string[] } | { ok: false; error: ContactIdsError } {
  const raw =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>).contact_ids
      : undefined;
  if (!Array.isArray(raw)) return { ok: false, error: 'contact_ids_required' };
  const ids = [...new Set(raw.filter((v): v is string => typeof v === 'string' && isUuid(v)))];
  if (ids.length === 0) return { ok: false, error: 'contact_ids_required' };
  if (ids.length > MEMBER_BATCH_MAX) return { ok: false, error: 'too_many_contact_ids' };
  return { ok: true, ids };
}
