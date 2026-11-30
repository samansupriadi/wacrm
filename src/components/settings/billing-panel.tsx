'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { CreditCard, Loader2, Receipt } from 'lucide-react';

import { useBilling } from '@/hooks/use-billing';
import {
  BILLING_PERIODS,
  checkoutAmount,
  daysUntil,
  formatIdr,
  type BillingPeriod,
  type Plan,
} from '@/lib/billing/plans';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { PlanFeatures } from '@/components/billing/plan-features';
import { cn } from '@/lib/utils';
import { SettingsPanelHead } from './settings-panel-head';

/**
 * Settings → Plan & billing.
 *
 * Everyone sees the current plan and usage; admins+ can buy or renew a
 * plan (Midtrans Snap checkout) and see invoices. Plan changes only
 * ever happen server-side (payment notification or platform admin).
 */
export function BillingPanel() {
  const t = useTranslations('Billing.panel');
  const tStatus = useTranslations('Billing.status');
  const tInvoice = useTranslations('Billing.invoiceStatus');
  const locale = useLocale();
  const { billing, loading, refresh } = useBilling();
  const searchParams = useSearchParams();
  const [period, setPeriod] = useState<BillingPeriod>(1);
  const [paying, setPaying] = useState<string | null>(null);
  const returned = useRef(false);

  // Back from the Midtrans page (?order=…): the notification may land a
  // moment later, so refresh now and once more shortly after.
  useEffect(() => {
    if (returned.current || !searchParams.get('order')) return;
    returned.current = true;
    toast.info(t('returnedFromPayment'));
    void refresh();
    const id = window.setTimeout(() => void refresh(), 5000);
    return () => window.clearTimeout(id);
  }, [searchParams, refresh, t]);

  if (loading && !billing) {
    return (
      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> {t('loading')}
      </div>
    );
  }
  if (!billing) {
    return <p className="text-muted-foreground text-sm">{t('loadFailed')}</p>;
  }

  const { subscription, subscribedPlan, plan, usage, plans, invoices } =
    billing;
  const status = subscription?.status ?? 'active';

  let periodLine: string | null = null;
  if (status === 'trialing' && subscription?.trial_ends_at) {
    periodLine = t('trialEnds', {
      date: new Date(subscription.trial_ends_at).toLocaleDateString(locale, {
        dateStyle: 'long',
      }),
      days: daysUntil(subscription.trial_ends_at) ?? 0,
    });
  } else if (status === 'active' && subscription?.current_period_end) {
    periodLine = t('periodEnds', {
      date: new Date(subscription.current_period_end).toLocaleDateString(
        locale,
        { dateStyle: 'long' }
      ),
      days: daysUntil(subscription.current_period_end) ?? 0,
    });
  }
  const fellBack = subscribedPlan && subscribedPlan.id !== plan.id;

  async function checkout(p: Plan) {
    setPaying(p.id);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: p.id, months: period }),
      });
      const body = (await res.json().catch(() => null)) as {
        redirectUrl?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.redirectUrl) {
        toast.error(body?.error ?? t('checkoutFailed'));
        setPaying(null);
        return;
      }
      window.location.href = body.redirectUrl;
    } catch {
      toast.error(t('checkoutFailed'));
      setPaying(null);
    }
  }

  const usageRows: { label: string; used: number; limit: number | null }[] = [
    { label: t('usageMembers'), used: usage.members, limit: plan.max_members },
    {
      label: t('usageContacts'),
      used: usage.contacts,
      limit: plan.max_contacts,
    },
    {
      label: t('usageBroadcasts'),
      used: usage.broadcastsThisMonth,
      limit: plan.max_broadcasts_per_month,
    },
  ];
  const paidPlans = plans.filter((p) => p.price_monthly_idr > 0);
  const fmtNum = (n: number) => new Intl.NumberFormat(locale).format(n);

  return (
    <section className="animate-in fade-in-50 max-w-4xl duration-200">
      <SettingsPanelHead title={t('title')} description={t('description')} />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-foreground flex items-center gap-2">
              <CreditCard className="text-primary size-4" />
              {t('currentPlan')}
            </CardTitle>
            <CardDescription className="text-muted-foreground">
              {periodLine ?? t('noExpiry')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-foreground text-2xl font-semibold">
                {plan.name}
              </span>
              <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium">
                {tStatus(status)}
              </span>
            </div>
            {fellBack && (
              <p className="text-sm text-amber-600 dark:text-amber-400">
                {t('fellBack', { plan: subscribedPlan.name })}
              </p>
            )}
            {subscription?.note && (
              <p className="bg-muted text-foreground rounded-md px-3 py-2 text-sm">
                {subscription.note}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">{t('usage')}</CardTitle>
            <CardDescription className="text-muted-foreground">
              {t('usageDesc')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {usageRows.map((row) => {
              const pct = row.limit
                ? Math.min(100, Math.round((row.used / row.limit) * 100))
                : 0;
              return (
                <div key={row.label}>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{row.label}</span>
                    <span className="text-foreground font-medium">
                      {row.limit === null
                        ? t('usedUnlimited', { used: fmtNum(row.used) })
                        : t('usedOf', {
                            used: fmtNum(row.used),
                            limit: fmtNum(row.limit),
                          })}
                    </span>
                  </div>
                  {row.limit !== null && (
                    <div className="bg-muted mt-1 h-1.5 overflow-hidden rounded-full">
                      <div
                        className={cn(
                          'h-full rounded-full',
                          pct >= 100
                            ? 'bg-destructive'
                            : pct >= 80
                              ? 'bg-amber-500'
                              : 'bg-primary'
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <div className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-foreground text-base font-semibold">
            {t('choosePlan')}
          </h3>
          <div
            className="border-border flex rounded-lg border p-0.5"
            role="radiogroup"
            aria-label={t('period')}
          >
            {BILLING_PERIODS.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={period === m}
                onClick={() => setPeriod(m)}
                className={cn(
                  'rounded-md px-3 py-1 text-sm transition-colors',
                  period === m
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {m === 12
                  ? t('periodYearly')
                  : t('periodMonths', { months: m })}
              </button>
            ))}
          </div>
        </div>
        {period === 12 && (
          <p className="text-primary mb-3 text-sm">{t('yearlySaving')}</p>
        )}

        {!billing.paymentsEnabled && (
          <p className="border-border bg-muted text-muted-foreground mb-3 rounded-md border px-3 py-2 text-sm">
            {t('paymentsDisabled')}
          </p>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          {paidPlans.map((p) => {
            const isCurrent = p.id === plan.id && status === 'active';
            return (
              <Card
                key={p.id}
                className={cn(p.id === plan.id && 'border-primary')}
              >
                <CardHeader>
                  <CardTitle className="text-foreground">{p.name}</CardTitle>
                  <CardDescription className="text-muted-foreground">
                    {p.description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <span className="text-foreground text-2xl font-semibold">
                      {formatIdr(p.price_monthly_idr)}
                    </span>
                    <span className="text-muted-foreground text-sm">
                      {t('perMonth')}
                    </span>
                    {period > 1 && (
                      <p className="text-muted-foreground text-xs">
                        {t('totalFor', {
                          total: formatIdr(checkoutAmount(p, period)),
                          months: period,
                        })}
                      </p>
                    )}
                  </div>
                  <PlanFeatures plan={p} />
                  {billing.canManageBilling && (
                    <Button
                      className="w-full"
                      variant={p.id === plan.id ? 'outline' : 'default'}
                      disabled={!billing.paymentsEnabled || paying !== null}
                      onClick={() => void checkout(p)}
                    >
                      {paying === p.id ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : isCurrent ? (
                        t('renew')
                      ) : (
                        t('choose', { plan: p.name })
                      )}
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
        {!billing.canManageBilling && (
          <p className="text-muted-foreground mt-3 text-sm">{t('adminOnly')}</p>
        )}
      </div>

      {billing.canManageBilling && (
        <div className="mt-8">
          <h3 className="text-foreground mb-3 flex items-center gap-2 text-base font-semibold">
            <Receipt className="text-primary size-4" /> {t('invoices')}
          </h3>
          {invoices.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('noInvoices')}</p>
          ) : (
            <div className="border-border overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-muted-foreground text-left">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t('colDate')}</th>
                    <th className="px-3 py-2 font-medium">{t('colPlan')}</th>
                    <th className="px-3 py-2 font-medium">{t('colAmount')}</th>
                    <th className="px-3 py-2 font-medium">{t('colStatus')}</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="border-border border-t">
                      <td className="text-foreground px-3 py-2">
                        {new Date(inv.created_at).toLocaleDateString(locale, {
                          dateStyle: 'medium',
                        })}
                      </td>
                      <td className="text-foreground px-3 py-2">
                        {(plans.find((p) => p.id === inv.plan_id)?.name ??
                          inv.plan_id) +
                          ' · ' +
                          t('periodMonths', { months: inv.months })}
                      </td>
                      <td className="text-foreground px-3 py-2">
                        {formatIdr(Number(inv.amount_idr))}
                      </td>
                      <td className="text-foreground px-3 py-2">
                        {tInvoice(inv.status)}
                        {inv.invoice_number && (
                          <span className="text-muted-foreground block text-xs">
                            {inv.invoice_number}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {inv.status === 'pending' && inv.redirect_url && (
                          <a
                            href={inv.redirect_url}
                            className="text-primary font-medium hover:underline"
                          >
                            {t('payNow')}
                          </a>
                        )}
                        {inv.status === 'paid' && inv.invoice_number && (
                          <a
                            href={`/api/billing/invoices/${inv.id}/pdf`}
                            className="text-primary font-medium hover:underline"
                          >
                            {t('downloadPdf')}
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
