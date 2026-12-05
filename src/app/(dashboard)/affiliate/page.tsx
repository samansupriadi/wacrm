'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Copy, Gift, Loader2, Wallet } from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';
import { formatIdr } from '@/lib/billing/plans';
import type { AffiliateSettings } from '@/lib/affiliates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface Overview {
  settings: AffiliateSettings | null;
  affiliate: {
    code: string;
    bank_name: string | null;
    bank_account_number: string | null;
    bank_account_holder: string | null;
  } | null;
  stats?: {
    referred: number;
    paying: number;
    earned: number;
    paid: number;
    available: number;
    onHold: number;
    inPayout: number;
  };
  commissions?: {
    id: string;
    referred_name: string | null;
    invoice_amount_idr: number;
    amount_idr: number;
    status: 'pending' | 'paid' | 'void';
    payout_id: string | null;
    created_at: string;
  }[];
  payouts?: {
    id: string;
    amount_idr: number;
    status: 'requested' | 'paid' | 'rejected';
    note: string | null;
    requested_at: string;
  }[];
}

export default function AffiliatePage() {
  const t = useTranslations('Affiliate');
  const locale = useLocale();
  const { canEditSettings, profileLoading } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(false);
  const [bank, setBank] = useState({
    bank_name: '',
    bank_account_number: '',
    bank_account_holder: '',
  });

  const load = useCallback(async () => {
    const res = await fetch('/api/affiliate', { cache: 'no-store' });
    if (!res.ok) return;
    const body = (await res.json()) as Overview;
    setData(body);
    if (body.affiliate) {
      setBank({
        bank_name: body.affiliate.bank_name ?? '',
        bank_account_number: body.affiliate.bank_account_number ?? '',
        bank_account_holder: body.affiliate.bank_account_holder ?? '',
      });
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after an awaited fetch
    if (canEditSettings) void load();
  }, [canEditSettings, load]);

  if (profileLoading) return null;
  if (!canEditSettings) {
    return <p className="text-muted-foreground text-sm">{t('adminOnly')}</p>;
  }
  if (!data)
    return <Loader2 className="text-muted-foreground size-5 animate-spin" />;

  const s = data.settings;
  const link =
    data.affiliate && typeof window !== 'undefined'
      ? `${window.location.origin}/signup?ref=${data.affiliate.code}`
      : '';
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { dateStyle: 'medium' });

  async function call(url: string, init: RequestInit, ok: string) {
    setBusy(true);
    const res = await fetch(url, init);
    setBusy(false);
    const body = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    if (!res.ok) {
      toast.error(body?.error ?? t('failed'));
      return false;
    }
    toast.success(ok);
    await load();
    return true;
  }

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-foreground flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Gift className="text-primary size-6" /> {t('title')}
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {s
            ? t('description', {
                percent: Number(s.commission_percent),
                months: s.recurring_months,
              })
            : ''}
        </p>
      </div>

      {!s?.is_enabled ? (
        <Card>
          <CardContent className="text-muted-foreground py-8 text-center text-sm">
            {t('programClosed')}
          </CardContent>
        </Card>
      ) : !data.affiliate ? (
        <Card>
          <CardContent className="py-10 text-center">
            <p className="text-foreground text-lg font-semibold">
              {t('joinTitle')}
            </p>
            <p className="text-muted-foreground mx-auto mt-2 max-w-lg text-sm">
              {t('joinDesc', {
                percent: Number(s.commission_percent),
                hold: s.hold_days,
                min: formatIdr(Number(s.min_payout_idr)),
              })}
            </p>
            <Button
              className="mt-6"
              disabled={busy}
              onClick={() =>
                void call('/api/affiliate', { method: 'POST' }, t('joined'))
              }
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : t('join')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">{t('yourLink')}</CardTitle>
              <CardDescription className="text-muted-foreground">
                {t('yourLinkDesc', { code: data.affiliate.code })}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Input
                readOnly
                value={link}
                className="min-w-0 flex-1"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(link).then(
                    () => toast.success(t('copied')),
                    () => toast.error(t('failed'))
                  );
                }}
              >
                <Copy className="size-4" /> {t('copy')}
              </Button>
            </CardContent>
          </Card>

          {data.stats && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                [t('statReferred'), String(data.stats.referred)],
                [t('statEarned'), formatIdr(data.stats.earned)],
                [t('statAvailable'), formatIdr(data.stats.available)],
                [t('statPaid'), formatIdr(data.stats.paid)],
              ].map(([label, value]) => (
                <Card key={label}>
                  <CardContent className="p-4">
                    <p className="text-muted-foreground text-xs">{label}</p>
                    <p className="text-foreground mt-1 text-lg font-semibold">
                      {value}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground flex items-center gap-2">
                  <Wallet className="text-primary size-4" /> {t('payoutTitle')}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('payoutDesc', {
                    hold: s.hold_days,
                    min: formatIdr(Number(s.min_payout_idr)),
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.stats && data.stats.onHold > 0 && (
                  <p className="text-muted-foreground text-sm">
                    {t('onHold', { amount: formatIdr(data.stats.onHold) })}
                  </p>
                )}
                {data.stats && data.stats.inPayout > 0 && (
                  <p className="text-muted-foreground text-sm">
                    {t('inPayout', { amount: formatIdr(data.stats.inPayout) })}
                  </p>
                )}
                <Button
                  disabled={
                    busy ||
                    !data.stats ||
                    data.stats.available < Number(s.min_payout_idr) ||
                    data.stats.available <= 0
                  }
                  onClick={() =>
                    void call(
                      '/api/affiliate/payout',
                      { method: 'POST' },
                      t('payoutRequested')
                    )
                  }
                >
                  {t('requestPayout', {
                    amount: formatIdr(data.stats?.available ?? 0),
                  })}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">
                  {t('bankTitle')}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {t('bankDesc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                {(
                  [
                    ['bank_name', t('bankName'), 'BCA'],
                    ['bank_account_number', t('bankNumber'), '1234567890'],
                    ['bank_account_holder', t('bankHolder'), ''],
                  ] as const
                ).map(([key, label, placeholder]) => (
                  <div key={key} className="grid gap-1.5">
                    <Label>{label}</Label>
                    <Input
                      value={bank[key]}
                      placeholder={placeholder}
                      onChange={(e) =>
                        setBank((b) => ({ ...b, [key]: e.target.value }))
                      }
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void call(
                      '/api/affiliate',
                      {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(bank),
                      },
                      t('bankSaved')
                    )
                  }
                >
                  {t('saveBank')}
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">
                {t('commissionsTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!data.commissions?.length ? (
                <p className="text-muted-foreground text-sm">
                  {t('noCommissions')}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-muted-foreground text-left">
                      <tr>
                        <th className="py-2 pr-3 font-medium">
                          {t('colDate')}
                        </th>
                        <th className="py-2 pr-3 font-medium">
                          {t('colCustomer')}
                        </th>
                        <th className="py-2 pr-3 font-medium">
                          {t('colPayment')}
                        </th>
                        <th className="py-2 pr-3 font-medium">
                          {t('colCommission')}
                        </th>
                        <th className="py-2 font-medium">{t('colStatus')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.commissions.map((c) => (
                        <tr key={c.id} className="border-border border-t">
                          <td className="text-foreground py-2 pr-3">
                            {date(c.created_at)}
                          </td>
                          <td className="text-foreground py-2 pr-3">
                            {c.referred_name ?? '—'}
                          </td>
                          <td className="text-foreground py-2 pr-3">
                            {formatIdr(Number(c.invoice_amount_idr))}
                          </td>
                          <td className="text-foreground py-2 pr-3 font-medium">
                            {formatIdr(Number(c.amount_idr))}
                          </td>
                          <td className="text-foreground py-2">
                            {t(
                              `commissionStatus.${c.status === 'pending' && c.payout_id ? 'inPayout' : c.status}`
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {!!data.payouts?.length && (
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">
                  {t('payoutsTitle')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-border divide-y text-sm">
                  {data.payouts.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap justify-between gap-2 py-2"
                    >
                      <span className="text-foreground">
                        {date(p.requested_at)} ·{' '}
                        {formatIdr(Number(p.amount_idr))}
                      </span>
                      <span className="text-muted-foreground">
                        {t(`payoutStatus.${p.status}`)}
                        {p.note ? ` — ${p.note}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
