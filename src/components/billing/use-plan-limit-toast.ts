'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { planLimitFromError } from '@/lib/billing/limits';

/**
 * Returns `(err) => boolean`: when `err` is a plan-limit rejection from
 * the database (migration 061 triggers) it shows a translated toast
 * with an "Upgrade" action and returns true; otherwise returns false so
 * the caller falls through to its own error handling.
 */
export function usePlanLimitToast(): (err: unknown) => boolean {
  const t = useTranslations('Billing.limitHit');
  const router = useRouter();
  return useCallback(
    (err: unknown) => {
      const hit = planLimitFromError(err);
      if (!hit) return false;
      toast.error(
        hit.limit === null
          ? t(`${hit.kind}NoNumber`)
          : t(hit.kind, { limit: hit.limit }),
        {
          action: {
            label: t('upgrade'),
            onClick: () => router.push('/settings?tab=billing'),
          },
          duration: 10_000,
        }
      );
      return true;
    },
    [t, router]
  );
}
