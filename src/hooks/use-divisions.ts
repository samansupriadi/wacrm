'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Division } from '@/types';

/** One fetch per page load shared by the inbox list, thread and settings. */
let cached: Promise<Division[]> | null = null;
const listeners = new Set<() => void>();

function load(): Promise<Division[]> {
  cached ??= Promise.resolve(
    createClient().from('divisions').select('id, name, mask_contacts').order('name'),
  ).then(({ data, error }) => {
    if (error) {
      cached = null;
      return [];
    }
    return (data ?? []) as Division[];
  });
  return cached;
}

/** Drop the cache and make every mounted useDivisions() refetch. */
export function invalidateDivisions() {
  cached = null;
  for (const notify of listeners) notify();
}

export function useDivisions() {
  const [divisions, setDivisions] = useState<Division[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const notify = () => setVersion((v) => v + 1);
    listeners.add(notify);
    return () => {
      listeners.delete(notify);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void load().then((rows) => {
      if (!cancelled) setDivisions(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const nameOf = useCallback(
    (id: string | null | undefined) => divisions.find((d) => d.id === id)?.name ?? null,
    [divisions],
  );
  return { divisions, nameOf };
}
