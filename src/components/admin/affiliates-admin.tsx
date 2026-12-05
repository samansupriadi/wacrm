'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Gift, Loader2 } from 'lucide-react';

import { formatIdr } from '@/lib/billing/plans';
import type { AffiliateSettings } from '@/lib/affiliates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface AdminData {
  settings: AffiliateSettings;
  payouts: {
    id: string;
    affiliate_name: string | null;
    amount_idr: number;
    status: 'requested' | 'paid' | 'rejected';
    bank_snapshot: {
      bank_name?: string;
      account_number?: string;
      account_holder?: string;
    };
    note: string | null;
    requested_at: string;
  }[];
  affiliates: {
    account_id: string;
    code: string;
    name: string | null;
    referred: number;
    earned: number;
  }[];
}

/** Platform admin: program settings, payout queue, top affiliates. */
export function AffiliatesAdmin() {
  const t = useTranslations('Admin.affiliates');
  const locale = useLocale();
  const [data, setData] = useState<AdminData | null>(null);
  const [form, setForm] = useState<AffiliateSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/affiliates', { cache: 'no-store' });
    if (!res.ok) return;
    const body = (await res.json()) as AdminData;
    setData(body);
    setForm(body.settings);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after an awaited fetch
    void load();
  }, [load]);

  async function saveSettings() {
    if (!form) return;
    setSaving(true);
    const res = await fetch('/api/admin/affiliates', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        is_enabled: form.is_enabled,
        commission_percent: Number(form.commission_percent),
        recurring_months: Number(form.recurring_months),
        hold_days: Number(form.hold_days),
        min_payout_idr: Number(form.min_payout_idr),
      }),
    });
    setSaving(false);
    if (!res.ok) toast.error(t('saveFailed'));
    else toast.success(t('saved'));
    void load();
  }

  async function resolve(id: string, status: 'paid' | 'rejected') {
    const note =
      window.prompt(status === 'paid' ? t('notePaid') : t('noteRejected')) ??
      null;
    if (note === null) return;
    const res = await fetch(`/api/admin/affiliates/payouts/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note }),
    });
    if (!res.ok) toast.error(t('saveFailed'));
    void load();
  }

  if (!data || !form) {
    return (
      <Card>
        <CardContent className="p-6">
          <Loader2 className="text-muted-foreground size-5 animate-spin" />
        </CardContent>
      </Card>
    );
  }

  const open = data.payouts.filter((p) => p.status === 'requested');
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { dateStyle: 'medium' });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-foreground flex items-center gap-2">
          <Gift className="text-primary size-4" /> {t('title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-foreground flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.is_enabled}
              onChange={(e) =>
                setForm({ ...form, is_enabled: e.target.checked })
              }
            />
            {t('enabled')}
          </label>
          {(
            [
              ['commission_percent', t('percent')],
              ['recurring_months', t('recurring')],
              ['hold_days', t('hold')],
              ['min_payout_idr', t('minPayout')],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="grid gap-1.5">
              <Label>{label}</Label>
              <Input
                type="number"
                min={0}
                value={String(form[key])}
                onChange={(e) =>
                  setForm({ ...form, [key]: Number(e.target.value) })
                }
              />
            </div>
          ))}
        </div>
        <p className="text-muted-foreground text-xs">{t('recurringHint')}</p>
        <Button size="sm" onClick={() => void saveSettings()} disabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : t('save')}
        </Button>

        <div>
          <h3 className="text-foreground mb-2 text-sm font-semibold">
            {t('payoutQueue', { count: open.length })}
          </h3>
          {open.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('noPayouts')}</p>
          ) : (
            <ul className="divide-border divide-y">
              {open.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-3 py-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-foreground font-medium">
                      {p.affiliate_name ?? '—'} ·{' '}
                      {formatIdr(Number(p.amount_idr))}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {date(p.requested_at)} · {p.bank_snapshot.bank_name}{' '}
                      {p.bank_snapshot.account_number} a.n.{' '}
                      {p.bank_snapshot.account_holder}
                    </p>
                  </div>
                  <Button size="sm" onClick={() => void resolve(p.id, 'paid')}>
                    {t('markPaid')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void resolve(p.id, 'rejected')}
                  >
                    {t('reject')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="text-foreground mb-2 text-sm font-semibold">
            {t('top')}
          </h3>
          {data.affiliates.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('noAffiliates')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-muted-foreground text-left">
                <tr>
                  <th className="py-1 pr-3 font-medium">{t('colAccount')}</th>
                  <th className="py-1 pr-3 font-medium">{t('colCode')}</th>
                  <th className="py-1 pr-3 font-medium">{t('colReferred')}</th>
                  <th className="py-1 font-medium">{t('colEarned')}</th>
                </tr>
              </thead>
              <tbody>
                {data.affiliates.map((a) => (
                  <tr key={a.account_id} className="border-border border-t">
                    <td className="text-foreground py-1.5 pr-3">
                      {a.name ?? '—'}
                    </td>
                    <td className="text-muted-foreground py-1.5 pr-3 font-mono">
                      {a.code}
                    </td>
                    <td className="text-foreground py-1.5 pr-3">
                      {a.referred}
                    </td>
                    <td className="text-foreground py-1.5">
                      {formatIdr(a.earned)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
