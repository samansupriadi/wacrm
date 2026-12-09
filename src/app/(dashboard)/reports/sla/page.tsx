'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { Download, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getDateLocale } from '@/i18n/date-locale';
import { useContactMask } from '@/hooks/use-contact-mask';
import { cn } from '@/lib/utils';
import {
  effectivePresence,
  slaRate,
  type SlaReport,
  type SlaStatus,
} from '@/lib/reports/sla';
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
import { PeriodSelect, StatTile, type ReportPeriod } from '@/components/reports/period-select';
import { useDurationFormatter } from '@/components/reports/duration';
import { formatNumber, formatPercent } from '@/lib/app-locale';

const SLA_FILTERS: (SlaStatus | 'all')[] = ['all', 'breached', 'pending', 'met'];

const SLA_STYLES: Record<SlaStatus, string> = {
  met: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  breached: 'bg-red-500/10 text-red-700 dark:text-red-400',
  pending: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
};

const PRESENCE_DOT = {
  online: 'bg-emerald-500',
  away: 'bg-amber-500',
  offline: 'bg-muted-foreground/40',
} as const;

export default function SlaReportPage() {
  const t = useTranslations('Reports.sla');
  const dateLocale = getDateLocale(useLocale());
  const duration = useDurationFormatter();
  const { phone: phoneOut } = useContactMask();

  const [period, setPeriod] = useState<ReportPeriod>(7);
  const [report, setReport] = useState<SlaReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slaFilter, setSlaFilter] = useState<SlaStatus | 'all'>('all');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    createClient()
      .rpc('sla_report', {
        p_days: period,
        p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      .then(({ data, error: rpcError }) => {
        if (cancelled) return;
        if (rpcError) {
          setError(rpcError.message);
        } else {
          setReport(data as SlaReport);
          setError(null);
        }
        setNow(Date.now());
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [period]);

  const agentName = useMemo(() => {
    const names = new Map<string, string>();
    for (const a of report?.agents ?? []) names.set(a.userId, a.name || t('unnamed'));
    return (id: string | null) => (id ? (names.get(id) ?? t('formerMember')) : '—');
  }, [report, t]);

  const sessions = useMemo(
    () => (report?.sessions ?? []).filter((s) => slaFilter === 'all' || s.sla === slaFilter),
    [report, slaFilter],
  );

  function exportCsv() {
    if (!report) return;
    const header = [
      t('csv.startedAt'), t('csv.contact'), t('csv.phone'), t('csv.channel'), t('csv.assigned'),
      t('csv.respondedBy'), t('csv.firstResponseMinutes'), t('csv.sla'), t('csv.resolvedAt'),
    ];
    const rows = report.sessions.map((s) => [
      format(new Date(s.startedAt), 'yyyy-MM-dd HH:mm'),
      s.contactName ?? '', phoneOut(s.contactPhone), s.channel ?? 'whatsapp',
      agentName(s.assignedAgentId), agentName(s.responderId),
      s.firstResponseMinutes === null ? '' : Math.round(s.firstResponseMinutes * 10) / 10,
      t(`status.${s.sla}`),
      s.closedAt ? format(new Date(s.closedAt), 'yyyy-MM-dd HH:mm') : '',
    ]);
    downloadCsv(datedFilename(`sla-${period}d`), toCsv(header, rows));
  }

  const summary = report?.summary;
  const metRate = summary ? slaRate(summary.slaMet, summary.slaBreached) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PeriodSelect
          value={period}
          onChange={(days) => {
            if (days === period) return;
            setLoading(true);
            setPeriod(days);
          }}
        />
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={loading || !report?.sessions.length}>
          <Download className="h-3.5 w-3.5" />
          {t('exportCsv')}
        </Button>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : error || !report || !summary ? (
        <p className="text-sm text-red-500">{error ?? t('loadFailed')}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label={t('kpi.firstResponse')} value={duration(summary.avgFirstResponse)} hint={t('kpi.target', { minutes: report.targetMinutes })} />
            <StatTile label={t('kpi.response')} value={duration(summary.avgResponse)} />
            <StatTile label={t('kpi.resolution')} value={duration(summary.avgResolution)} hint={t('kpi.resolvedCount', { count: summary.resolved })} />
            <StatTile
              label={t('kpi.slaMet')}
              value={metRate === null ? '—' : formatPercent(metRate, 0)}
              hint={t('kpi.slaCounts', { met: summary.slaMet, breached: summary.slaBreached, pending: summary.slaPending })}
              tone={metRate === null ? undefined : metRate >= 90 ? 'good' : metRate >= 70 ? 'warn' : 'bad'}
            />
            <StatTile label={t('kpi.sessions')} value={formatNumber(summary.sessions)} />
            <StatTile label={t('kpi.unassigned')} value={formatNumber(summary.unassigned)} tone={summary.unassigned > 0 ? 'warn' : undefined} />
            <StatTile label={t('kpi.assigned')} value={formatNumber(summary.assigned)} />
            <StatTile label={t('kpi.resolved')} value={formatNumber(summary.resolved)} />
          </div>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">{t('agentsTitle')}</h2>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('agent')}</TableHead>
                    <TableHead className="text-right">{t('open')}</TableHead>
                    <TableHead className="text-right">{t('kpi.firstResponse')}</TableHead>
                    <TableHead className="text-right">{t('kpi.slaMet')}</TableHead>
                    <TableHead className="hidden text-right md:table-cell">{t('kpi.response')}</TableHead>
                    <TableHead className="hidden text-right md:table-cell">{t('replies')}</TableHead>
                    <TableHead className="text-right">{t('kpi.resolved')}</TableHead>
                    <TableHead className="hidden text-right lg:table-cell">{t('kpi.resolution')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.agents.map((a) => {
                    const presence = effectivePresence(a.presence, a.lastSeenAt, now);
                    const agentRate = slaRate(a.slaMet, a.firstResponses - a.slaMet);
                    return (
                      <TableRow key={a.userId}>
                        <TableCell>
                          <span className="inline-flex items-center gap-2">
                            <span className={cn('h-2 w-2 rounded-full', PRESENCE_DOT[presence])} title={t(`presence.${presence}`)} />
                            <span className="font-medium text-foreground">{a.name || t('unnamed')}</span>
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{a.open}</TableCell>
                        <TableCell className="text-right tabular-nums">{duration(a.avgFirstResponse)}</TableCell>
                        <TableCell className="text-right tabular-nums">{agentRate === null ? '—' : formatPercent(agentRate, 0)}</TableCell>
                        <TableCell className="hidden text-right tabular-nums md:table-cell">{duration(a.avgResponse)}</TableCell>
                        <TableCell className="hidden text-right tabular-nums md:table-cell">{a.replies}</TableCell>
                        <TableCell className="text-right tabular-nums">{a.resolved}</TableCell>
                        <TableCell className="hidden text-right tabular-nums lg:table-cell">{duration(a.avgResolution)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">{t('sessionsTitle')}</h2>
              <div className="flex flex-wrap gap-1">
                {SLA_FILTERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setSlaFilter(f)}
                    aria-pressed={slaFilter === f}
                    className={cn(
                      'rounded-full border px-2.5 py-0.5 text-xs',
                      slaFilter === f ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {f === 'all' ? t('filterAll') : t(`status.${f}`)}
                  </button>
                ))}
              </div>
            </div>
            {sessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
                {t('emptySessions')}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('csv.contact')}</TableHead>
                      <TableHead className="hidden md:table-cell">{t('csv.startedAt')}</TableHead>
                      <TableHead className="hidden lg:table-cell">{t('csv.assigned')}</TableHead>
                      <TableHead className="text-right">{t('kpi.firstResponse')}</TableHead>
                      <TableHead>{t('csv.sla')}</TableHead>
                      <TableHead className="hidden md:table-cell">{t('csv.resolvedAt')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sessions.slice(0, 200).map((s) => (
                      <TableRow key={`${s.conversationId}-${s.startedAt}`}>
                        <TableCell>
                          <Link href={`/inbox?c=${s.conversationId}`} className="font-medium text-foreground hover:text-primary">
                            {s.contactName || phoneOut(s.contactPhone) || t('unknownContact')}
                          </Link>
                          <p className="text-xs text-muted-foreground md:hidden">
                            {format(new Date(s.startedAt), 'd MMM HH:mm', { locale: dateLocale })}
                          </p>
                        </TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                          {format(new Date(s.startedAt), 'd MMM yyyy, HH:mm', { locale: dateLocale })}
                        </TableCell>
                        <TableCell className="hidden text-sm lg:table-cell">{agentName(s.assignedAgentId)}</TableCell>
                        <TableCell className="text-right tabular-nums">{duration(s.firstResponseMinutes)}</TableCell>
                        <TableCell>
                          <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', SLA_STYLES[s.sla])}>
                            {t(`status.${s.sla}`)}
                          </span>
                        </TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                          {s.closedAt ? format(new Date(s.closedAt), 'd MMM, HH:mm', { locale: dateLocale }) : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            {sessions.length > 200 && (
              <p className="text-xs text-muted-foreground">{t('truncated', { shown: 200, total: sessions.length })}</p>
            )}
            <p className="text-xs text-muted-foreground">{t('definitions')}</p>
          </section>
        </>
      )}
    </div>
  );
}
