'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { AlertTriangle, Ban, Sparkles } from 'lucide-react';

import { useBilling } from '@/hooks/use-billing';
import { daysUntil, FREE_PLAN_ID } from '@/lib/billing/plans';
import { cn } from '@/lib/utils';

/**
 * One-line strip above every dashboard page:
 *   - trial running        → "N days left in your Pro trial"
 *   - trial/period lapsed  → "You're on Free now — upgrade"
 *   - paid period ≤ 7 days → "Renews/ends in N days"
 * Renders nothing for a healthy paid subscription.
 */
export function SubscriptionBanner() {
  const { billing } = useBilling();
  const t = useTranslations('Billing.banner');
  if (!billing || billing.suspended) return null;

  const sub = billing.subscription;
  const planName = billing.subscribedPlan?.name ?? billing.plan.name;
  let tone: 'info' | 'warn' = 'info';
  let text: string | null = null;

  if (sub?.status === 'trialing' && billing.plan.id !== FREE_PLAN_ID) {
    const d = daysUntil(sub.trial_ends_at);
    if (d !== null) text = t('trialDaysLeft', { days: d, plan: planName });
  } else if (
    sub &&
    billing.plan.id === FREE_PLAN_ID &&
    sub.plan_id !== FREE_PLAN_ID
  ) {
    tone = 'warn';
    text = t('lapsed', { plan: planName });
  } else if (sub?.status === 'active' && billing.plan.price_monthly_idr > 0) {
    const d = daysUntil(sub.current_period_end);
    if (d !== null && d <= 7) {
      tone = 'warn';
      text = t('endsSoon', { days: d, plan: planName });
    }
  }

  if (!text) return null;
  const Icon = tone === 'warn' ? AlertTriangle : Sparkles;

  return (
    <div
      className={cn(
        'mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm',
        tone === 'warn'
          ? 'text-foreground border-amber-500/40 bg-amber-500/10'
          : 'border-primary/30 bg-primary/5 text-foreground'
      )}
    >
      <Icon
        className={cn(
          'size-4 shrink-0',
          tone === 'warn' ? 'text-amber-500' : 'text-primary'
        )}
      />
      <span className="min-w-0 flex-1">{text}</span>
      {billing.canManageBilling && (
        <Link
          href="/settings?tab=billing"
          className="text-primary font-medium hover:underline"
        >
          {t('cta')}
        </Link>
      )}
    </div>
  );
}

/** Full-page block for a suspended tenant. */
export function SuspendedScreen({ onSignOut }: { onSignOut: () => void }) {
  const { billing } = useBilling();
  const t = useTranslations('Billing.suspended');
  return (
    <div className="bg-background flex h-screen items-center justify-center p-4">
      <div className="border-border bg-card w-full max-w-md rounded-xl border p-6 text-center shadow-sm">
        <div className="bg-destructive/10 mx-auto mb-4 flex size-12 items-center justify-center rounded-full">
          <Ban className="text-destructive size-6" />
        </div>
        <h1 className="text-foreground text-lg font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground mt-2 text-sm">{t('description')}</p>
        {billing?.subscription?.note && (
          <p className="bg-muted text-foreground mt-3 rounded-md px-3 py-2 text-sm">
            {billing.subscription.note}
          </p>
        )}
        <button
          type="button"
          onClick={onSignOut}
          className="text-primary mt-5 text-sm font-medium hover:underline"
        >
          {t('signOut')}
        </button>
      </div>
    </div>
  );
}
