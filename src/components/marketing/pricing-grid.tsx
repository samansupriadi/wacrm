'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { PlanFeatures } from '@/components/billing/plan-features';
import {
  BILLING_PERIODS,
  checkoutAmount,
  formatIdr,
  type BillingPeriod,
  type Plan,
} from '@/lib/billing/plans';
import { cn } from '@/lib/utils';

/** Public plan cards with a period toggle. Every CTA goes to signup. */
export function PricingGrid({
  plans,
  trialDays,
  trialPlanId,
}: {
  plans: Plan[];
  trialDays: number;
  trialPlanId: string;
}) {
  const t = useTranslations('Landing.pricing');
  const [period, setPeriod] = useState<BillingPeriod>(1);
  const highlight = plans.find((p) => p.id === trialPlanId)?.id ?? null;

  return (
    <div>
      <div className="mb-6 flex flex-col items-center gap-2">
        <div
          className="border-border flex rounded-lg border p-0.5"
          role="radiogroup"
          aria-label={t('period')}
        >
          {BILLING_PERIODS.filter((m) => m === 1 || m === 12).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={period === m}
              onClick={() => setPeriod(m)}
              className={cn(
                'rounded-md px-4 py-1.5 text-sm transition-colors',
                period === m
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {m === 12 ? t('yearly') : t('monthly')}
            </button>
          ))}
        </div>
        {period === 12 && (
          <p className="text-primary text-sm">{t('yearlySaving')}</p>
        )}
      </div>

      <div
        className={cn(
          'grid gap-4',
          plans.length >= 4 ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'
        )}
      >
        {plans.map((p) => {
          const free = p.price_monthly_idr === 0;
          const monthly =
            period === 12
              ? Math.round(checkoutAmount(p, 12) / 12)
              : p.price_monthly_idr;
          return (
            <div
              key={p.id}
              className={cn(
                'bg-card flex flex-col rounded-xl border p-5',
                p.id === highlight
                  ? 'border-primary shadow-md'
                  : 'border-border'
              )}
            >
              {p.id === highlight && (
                <span className="bg-primary/10 text-primary mb-2 self-start rounded-full px-2 py-0.5 text-xs font-medium">
                  {t('popular')}
                </span>
              )}
              <h3 className="text-lg font-semibold">{p.name}</h3>
              <p className="text-muted-foreground mt-1 min-h-10 text-sm">
                {p.description}
              </p>
              <div className="my-4">
                <span className="text-3xl font-bold">
                  {free ? t('free') : formatIdr(monthly)}
                </span>
                {!free && (
                  <span className="text-muted-foreground text-sm">
                    {t('perMonth')}
                  </span>
                )}
                {!free && period === 12 && (
                  <p className="text-muted-foreground text-xs">
                    {t('billedYearly', {
                      total: formatIdr(checkoutAmount(p, 12)),
                    })}
                  </p>
                )}
              </div>
              <PlanFeatures plan={p} className="flex-1" />
              <Link
                href="/signup"
                className={cn(
                  'mt-5 rounded-lg px-4 py-2 text-center text-sm font-medium',
                  p.id === highlight
                    ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                    : 'border-border hover:bg-muted border'
                )}
              >
                {free
                  ? t('startFree')
                  : trialDays > 0
                    ? t('startTrial', { days: trialDays })
                    : t('choose')}
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
