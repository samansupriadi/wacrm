'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { displayHandle, maskPhone, shouldMask } from '@/lib/contacts/mask';

type HandleSource = Parameters<typeof displayHandle>[0];
type DivisionFlags = { mask_contacts: boolean }[];

/** Shared per user so a long conversation list makes one query, refreshed every 5 min. */
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; flags: Promise<DivisionFlags> }>();

function loadFlags(userId: string): Promise<DivisionFlags> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.flags;
  const flags = Promise.resolve(
    createClient()
      .from('division_members')
      .select('division:divisions(mask_contacts)')
      .eq('user_id', userId),
  ).then(({ data, error }) => {
    // Fail closed: if we cannot tell, keep numbers masked.
    if (error) {
      console.error('[contact mask] could not load divisions:', error.message);
      return [{ mask_contacts: true }];
    }
    return ((data ?? []) as { division: DivisionFlags[number] | DivisionFlags | null }[]).flatMap((row) =>
      Array.isArray(row.division) ? row.division : row.division ? [row.division] : [],
    );
  });
  cache.set(userId, { at: Date.now(), flags });
  return flags;
}

/** Call after changing division membership or masking so the next render refetches. */
export function invalidateContactMask() {
  cache.clear();
}

/**
 * Whether the signed-in member sees contact numbers masked (agents and
 * viewers in a division with mask_contacts, migration 075), plus
 * formatters that apply it. While the answer loads, agents and viewers
 * see masked values so a number never flashes on screen.
 */
export function useContactMask() {
  const { user, accountRole } = useAuth();
  const userId = user?.id ?? null;
  const roleMayMask = accountRole === 'agent' || accountRole === 'viewer';
  const [resolved, setResolved] = useState<{ userId: string; masked: boolean } | null>(null);

  useEffect(() => {
    if (!userId || !roleMayMask) return;
    let cancelled = false;
    void loadFlags(userId).then((flags) => {
      if (!cancelled) setResolved({ userId, masked: shouldMask(accountRole, flags) });
    });
    return () => {
      cancelled = true;
    };
  }, [userId, roleMayMask, accountRole]);

  const masked = roleMayMask && (resolved?.userId === userId ? resolved.masked : true);

  const handle = useCallback((contact: HandleSource) => displayHandle(contact, masked), [masked]);
  const phone = useCallback(
    (value: string | null | undefined) => (value ? (masked ? maskPhone(value) : value) : ''),
    [masked],
  );

  return { masked, handle, phone };
}
