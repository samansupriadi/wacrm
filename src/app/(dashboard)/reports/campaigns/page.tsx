'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { Download, Loader2, Settings2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { getDateLocale } from '@/i18n/date-locale';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import {
  DEFAULT_RATE_CARD,
  rate,
  summarizeCampaignCosts,
  type CampaignBroadcast,
  type RateCard,
  type TemplateCategory,
  type TemplateRef,
} from '@/lib/reports/campaign-cost';
import { datedFilename, downloadCsv, toCsv } from '@/lib/export/csv';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PeriodSelect, StatTile, periodStart, type ReportPeriod } from '@/components/reports/period-select';
import { RateCardDialog } from '@/components/reports/rate-card-dialog';

const BROADCAST_COLUMNS =
  'id, name, template_name, template_language, status, total_recipients, sent_count, delivered_count, read_count, replied_count, failed_count, created_at';

function money(value: number, currency: string, fractionDigits = 0) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(fractionDigits)}`;
  }
}

export default function CampaignReportPage() {
  const t = useTranslations('Reports.campaigns');
  const dateLocale = getDateLocale(useLocale());
  const { accountId, canEditSettings } = useAuth();

  const [period, setPeriod] = useState<ReportPeriod>(30);
  const [broadcasts, setBroadcasts] = useState<CampaignBroadcast[]>([]);
  const [templates, setTemplates] = useState<TemplateRef[]>([]);
  const [rates, setRates] = useState<RateCard>(DEFAULT_RATE_CARD);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ratesOpen, setRatesOpen] = useState(false);

  const load = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    const supabase = createClient();
    const since = periodStart(period);
    try {
      const [rows, tpl, account] = await Promise.all([
        fetchAllPages<CampaignBroadcast>((from, to) =>
          supabase
            .from('broadcasts')
            .select(BROADCAST_COLUMNS)
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .order('id')
            .range(from, to),
        ),
        supabase.from('message_templates').select('name, language, category'),
        supabase
          .from('accounts')
          .select('wa_rate_currency, wa_rate_marketing, wa_rate_utility, wa_rate_authentication')
          .eq('id', accountId)
          .maybeSingle(),
      ]);
      setBroadcasts(rows);
      setTemplates((tpl.data as TemplateRef[]) ?? []);
      if (account.data) {
        setRates({
          currency: account.data.wa_rate_currency,
          Marketing: Number(account.data.wa_rate_marketing),
          Utility: Number(account.data.wa_rate_utility),
          Authentication: Number(account.data.wa_rate_authentication),
        });
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [accountId, period, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(
    () => summarizeCampaignCosts(broadcasts, templates, rates),
    [broadcasts, templates, rates],
  );
  const { totals } = summary;
  const base = totals.recipients;

  function exportCsv() {
    const header = [
      t('csv.date'), t('csv.campaign'), t('csv.template'), t('csv.category'),
      t('csv.recipients'), t('csv.sent'), t('csv.delivered'), t('csv.read'),
      t('csv.replied'), t('csv.failed'), t('csv.ratePerMessage', { currency: rates.currency }),
      t('csv.cost', { currency: rates.currency }),
    ];
    const rows = summary.rows.map((r) => [
      format(new Date(r.createdAt), 'yyyy-MM-dd HH:mm'),
      r.name, r.template, r.category ?? t('unknownCategory'),
      r.recipients, r.sent, r.delivered, r.read, r.replied, r.failed, r.rate, r.cost,
    ]);
    downloadCsv(datedFilename(`campaign-cost-${period}d`), toCsv(header, rows));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PeriodSelect value={period} onChange={setPeriod} />
        <div className="flex flex-wrap gap-2">
          {canEditSettings && accountId && (
            <Button variant="outline" size="sm" onClick={() => setRatesOpen(true)}>
              <Settings2 className="h-3.5 w-3.5" />
              {t('editRates')}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={loading || summary.rows.length === 0}>
            <Download className="h-3.5 w-3.5" />
            {t('exportCsv')}
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : error ? (
        <p className="text-sm text-red-500">{error}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatTile label={t('kpi.messages')} value={totals.recipients.toLocaleString()} hint={t('kpi.campaigns', { count: totals.campaigns })} />
            <StatTile label={t('kpi.delivered')} value={`${rate(totals.delivered, base)}%`} hint={totals.delivered.toLocaleString()} />
            <StatTile label={t('kpi.read')} value={`${rate(totals.read, base)}%`} hint={totals.read.toLocaleString()} />
            <StatTile label={t('kpi.replied')} value={`${rate(totals.replied, base)}%`} hint={totals.replied.toLocaleString()} />
            <StatTile label={t('kpi.failed')} value={`${rate(totals.failed, base)}%`} hint={totals.failed.toLocaleString()} tone={totals.failed > 0 ? 'bad' : undefined} />
            <StatTile label={t('kpi.cost')} value={money(totals.cost, rates.currency)} hint={t('kpi.estimate')} />
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {(['Marketing', 'Utility', 'Authentication'] as TemplateCategory[]).map((category) => (
              <div key={category} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium text-foreground">{t(`rates.category.${category}`)}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('perMessage', { rate: money(rates[category], rates.currency, 2) })}
                  </p>
                </div>
                <p className="mt-2 text-lg font-semibold tabular-nums text-foreground">
                  {money(summary.byCategory[category].cost, rates.currency)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('deliveredCount', { count: summary.byCategory[category].delivered })}
                </p>
              </div>
            ))}
          </div>
          {summary.byCategory.unknown.delivered > 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              {t('unknownNote', { count: summary.byCategory.unknown.delivered })}
            </p>
          )}

          {summary.rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
              {t('empty')}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('csv.campaign')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('csv.category')}</TableHead>
                    <TableHead className="text-right">{t('csv.recipients')}</TableHead>
                    <TableHead className="text-right">{t('kpi.delivered')}</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">{t('kpi.read')}</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">{t('kpi.replied')}</TableHead>
                    <TableHead className="text-right">{t('kpi.failed')}</TableHead>
                    <TableHead className="text-right">{t('kpi.cost')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <Link href={`/broadcasts/${r.id}`} className="font-medium text-foreground hover:text-primary">
                          {r.name}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {r.template} · {format(new Date(r.createdAt), 'd MMM yyyy', { locale: dateLocale })}
                        </p>
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">
                        {r.category ? t(`rates.category.${r.category}`) : t('unknownCategory')}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.recipients.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">{rate(r.delivered, r.recipients)}%</TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">{rate(r.read, r.recipients)}%</TableCell>
                      <TableCell className="hidden text-right tabular-nums lg:table-cell">{rate(r.replied, r.recipients)}%</TableCell>
                      <TableCell className="text-right tabular-nums">{r.failed.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(r.cost, rates.currency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{t('disclaimer')}</p>
        </>
      )}

      {accountId && (
        <RateCardDialog
          open={ratesOpen}
          onOpenChange={setRatesOpen}
          accountId={accountId}
          rates={rates}
          onSaved={setRates}
        />
      )}
    </div>
  );
}
