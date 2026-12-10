import { chunk } from '@/lib/supabase/paged-query';
import { MEMBER_BATCH_MAX } from './validate';

/** Error from the recipient-list API, carrying the server's message. */
export class RecipientListApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new RecipientListApiError(
      typeof data.error === 'string' ? data.error : res.statusText,
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
    );
  }
  return data as T;
}

export function createRecipientList(input: { name: string; description?: string }) {
  return call<{ recipient_list: { id: string } }>('/api/recipient-lists', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateRecipientList(id: string, input: { name?: string; description?: string }) {
  return call<{ ok?: boolean }>(`/api/recipient-lists/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteRecipientList(id: string) {
  return call<{ ok: boolean }>(`/api/recipient-lists/${id}`, { method: 'DELETE' });
}

/**
 * Adds contacts in batches the API accepts; `onProgress` reports how
 * many ids have been sent so far. Returns how many joined the list
 * (already-present members count as added; foreign ids are skipped).
 */
export async function addRecipientListMembers(
  id: string,
  contactIds: readonly string[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ added: number; skipped: number }> {
  const unique = [...new Set(contactIds)];
  let added = 0;
  let skipped = 0;
  let done = 0;
  for (const batch of chunk(unique, MEMBER_BATCH_MAX)) {
    const res = await call<{ added: number; skipped: number }>(
      `/api/recipient-lists/${id}/members`,
      { method: 'POST', body: JSON.stringify({ contact_ids: batch }) },
    );
    added += res.added;
    skipped += res.skipped;
    done += batch.length;
    onProgress?.(done, unique.length);
  }
  return { added, skipped };
}

export async function removeRecipientListMembers(
  id: string,
  contactIds: readonly string[],
): Promise<number> {
  let removed = 0;
  for (const batch of chunk([...new Set(contactIds)], MEMBER_BATCH_MAX)) {
    const res = await call<{ removed: number }>(`/api/recipient-lists/${id}/members`, {
      method: 'DELETE',
      body: JSON.stringify({ contact_ids: batch }),
    });
    removed += res.removed;
  }
  return removed;
}
