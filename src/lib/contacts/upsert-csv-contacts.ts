import type { SupabaseClient } from '@supabase/supabase-js';

import { normalizeKey } from '@/lib/contacts/dedupe';
import { fetchAllInChunks } from '@/lib/supabase/paged-query';
import type { Contact } from '@/types';

export interface CsvContactRow {
  phone: string;
  name?: string;
}

export interface UpsertCsvContactsOptions {
  userId: string;
  accountId: string;
  /** Turn a lookup / insert failure into the caller's (translated) message. */
  lookupFailed: (message: string) => string;
  createFailed: (message: string) => string;
}

/** Rows per insert request; PostgREST has a default payload cap. */
const INSERT_CHUNK = 200;

/**
 * Resolves CSV phone/name rows to real contacts in this account: looks
 * each number up and inserts the ones that don't exist yet. Used by the
 * broadcast wizard (CSV audience) and by recipient-list CSV import.
 *
 * Matching is on the normalized number throughout, so it agrees with the
 * account-wide UNIQUE (account_id, phone_normalized) index (migration
 * 022): "+1 555-0100" and "15550100" are one contact, not a 23505.
 * Lookups are account-scoped, not user-scoped, so a teammate's contact
 * is matched instead of colliding on insert.
 *
 * Returns contacts in CSV order, one per distinct number.
 */
export async function upsertCsvContacts(
  supabase: SupabaseClient,
  csvRows: CsvContactRow[],
  { userId, accountId, lookupFailed, createFailed }: UpsertCsvContactsOptions,
): Promise<Contact[]> {
  if (csvRows.length === 0) return [];

  const uniqueByKey = new Map<string, CsvContactRow>();
  for (const row of csvRows) {
    const key = normalizeKey(row.phone);
    if (key && !uniqueByKey.has(key)) uniqueByKey.set(key, row);
  }
  const keys = [...uniqueByKey.keys()];

  let existing: Contact[];
  try {
    existing = await fetchAllInChunks<Contact, string>(keys, (slice, from, to) =>
      supabase
        .from('contacts')
        .select('*')
        .eq('account_id', accountId)
        .in('phone_normalized', slice)
        .order('id')
        .range(from, to),
    );
  } catch (err) {
    throw new Error(lookupFailed(err instanceof Error ? err.message : String(err)));
  }

  const byKey = new Map<string, Contact>();
  for (const c of existing) {
    const key = normalizeKey(c.phone ?? '');
    if (key) byKey.set(key, c);
  }

  const missing = keys
    .filter((k) => !byKey.has(k))
    .map((k) => uniqueByKey.get(k)!)
    .map((row) => ({
      user_id: userId,
      account_id: accountId,
      phone: row.phone,
      name: row.name ?? null,
    }));

  for (let i = 0; i < missing.length; i += INSERT_CHUNK) {
    const { data: inserted, error } = await supabase
      .from('contacts')
      .insert(missing.slice(i, i + INSERT_CHUNK))
      .select();
    if (error) throw new Error(createFailed(error.message));
    for (const c of (inserted ?? []) as Contact[]) {
      const key = normalizeKey(c.phone ?? '');
      if (key) byKey.set(key, c);
    }
  }

  return keys.map((k) => byKey.get(k)).filter((c): c is Contact => Boolean(c));
}
