'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { Download, Loader2, Star } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useContactMask } from '@/hooks/use-contact-mask';
import { getDateLocale } from '@/i18n/date-locale';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { CSAT_SCORES, summarizeScores } from '@/lib/inbox/csat';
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
import {
  PeriodSelect,
  StatTile,
  periodStart,
  type ReportPeriod,
} from '@/components/reports/period-select';
import { appLocale, formatNumber, formatPercent } from '@/lib/app-locale';

interface SurveyRow {
  id: string;
  conversation_id: string;
  agent_id: string | null;
  closed_at: string;
  auto_resolved: boolean;
  sent_at: string | null;
  send_error: string | null;
  score: number | null;
  responded_at: string | null;
  created_at: string;
  contact: { name: string | null; phone: string | null } | null;
}

type ContactEmbed = { name: string | null; phone: string | null };
type RawSurveyRow = Omit<SurveyRow, 'contact'> & { contact: ContactEmbed | ContactEmbed[] | null };

/** PostgREST types a to-one embed as an array; normalise to one object. */
function normalize(row: RawSurveyRow): SurveyRow {
  const contact = Array.isArray(row.contact) ? (row.contact[0] ?? null) : row.contact;
  return { ...row, contact };
}

export default function CsatReportPage() {
  const t = useTranslations('Reports.csat');
  const dateLocale = getDateLocale(useLocale());
  const { accountId } = useAuth();
  const { phone: phoneOut } = useContactMask();

  const [period, setPeriod] = useState<ReportPeriod>(30);
  const [rows, setRows] = useState<SurveyRow[]>([]);
  const [agents, setAgents] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const supabase = createClient();
    const since = periodStart(period);
    Promise.all([
      fetchAllPages<RawSurveyRow>((from, to) =>
        supabase
          .from('csat_surveys')
          .select(
            'id, conversation_id, agent_id, closed_at, auto_resolved, sent_at, send_error, score, responded_at, created_at, contact:contacts(name, phone)',
          )
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to),
      ),
      supabase.from('profiles').select('user_id, full_name').eq('account_id', accountId),
    ])
      .then(([surveys, profiles]) => {
        if (cancelled) return;
        setRows(surveys.map(normalize));
        setAgents(
          new Map(
            ((profiles.data as { user_id: string; full_name: string | null }[]) ?? []).map((p) => [
              p.user_id,
              p.full_name || t('unnamed'),
            ]),
          ),
        );
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('loadFailed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, period, t]);

  const sent = rows.filter((r) => r.sent_at);
  const overall = useMemo(() => summarizeScores(rows.map((r) => r.score)), [rows]);
  const byAgent = useMemo(() => {
    const groups = new Map<string, (number | null)[]>();
    for (const r of rows) {
      if (!r.sent_at) continue;
      const key = r.agent_id ?? '';
      groups.set(key, [...(groups.get(key) ?? []), r.score]);
    }
    return [...groups.entries()]
      .map(([agentId, scores]) => ({ agentId, sent: scores.length, ...summarizeScores(scores) }))
      .sort((a, b) => b.responses - a.responses);
  }, [rows]);

  const agentName = (id: string | null) =>
    id ? (agents.get(id) ?? t('formerMember')) : t('unassigned');
  const responseRate = sent.length ? Math.round((overall.responses / sent.length) * 1000) / 10 : null;

  function exportCsv() {
    const header = [
      t('csv.closedAt'), t('csv.contact'), t('csv.phone'), t('csv.agent'), t('csv.autoResolved'),
      t('csv.sentAt'), t('csv.score'), t('csv.respondedAt'), t('csv.error'),
    ];
    const data = rows.map((r) => [
      format(new Date(r.closed_at), 'yyyy-MM-dd HH:mm'),
      r.contact?.name ?? '', phoneOut(r.contact?.phone), agentName(r.agent_id),
      r.auto_resolved ? t('yes') : t('no'),
      r.sent_at ? format(new Date(r.sent_at), 'yyyy-MM-dd HH:mm') : '',
      r.score ?? '',
      r.responded_at ? format(new Date(r.responded_at), 'yyyy-MM-dd HH:mm') : '',
      r.send_error ?? '',
    ]);
    downloadCsv(datedFilename(`csat-${period}d`), toCsv(header, data));
  }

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
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={loading || rows.length === 0}>
          <Download className="h-3.5 w-3.5" />
          {t('exportCsv')}
        </Button>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : error ? (
        <p className="text-sm text-red-500">{error}</p>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
          <p>{t('empty')}</p>
          <Link href="/settings?tab=inbox" className="mt-2 inline-block text-primary hover:underline">
            {t('enableLink')}
          </Link>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile
              label={t('kpi.average')}
              value={overall.average === null ? '—' : overall.average.toLocaleString(appLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              hint={t('kpi.outOf')}
            />
            <StatTile
              label={t('kpi.satisfied')}
              value={overall.satisfied === null ? '—' : formatPercent(overall.satisfied, 0)}
              tone={overall.satisfied === null ? undefined : overall.satisfied >= 80 ? 'good' : overall.satisfied >= 60 ? 'warn' : 'bad'}
            />
            <StatTile label={t('kpi.sent')} value={formatNumber(sent.length)} hint={t('kpi.failed', { count: rows.length - sent.length })} />
            <StatTile
              label={t('kpi.responseRate')}
              value={responseRate === null ? '—' : formatPercent(responseRate, 0)}
              hint={t('kpi.responses', { count: overall.responses })}
            />
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <p className="mb-3 text-sm font-semibold text-foreground">{t('distribution')}</p>
            <div className="space-y-2">
              {CSAT_SCORES.map((score) => {
                const count = overall.counts[score];
                const pct = overall.responses ? (count / overall.responses) * 100 : 0;
                return (
                  <div key={score} className="flex items-center gap-3 text-sm">
                    <span className="flex w-10 items-center gap-1 tabular-nums text-muted-foreground">
                      {score} <Star className="h-3 w-3" aria-hidden />
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-10 text-right tabular-nums text-foreground">{count}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">{t('byAgent')}</h2>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('csv.agent')}</TableHead>
                    <TableHead className="text-right">{t('kpi.sent')}</TableHead>
                    <TableHead className="text-right">{t('columnResponses')}</TableHead>
                    <TableHead className="text-right">{t('kpi.average')}</TableHead>
                    <TableHead className="text-right">{t('kpi.satisfied')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byAgent.map((a) => (
                    <TableRow key={a.agentId || 'none'}>
                      <TableCell className="font-medium text-foreground">{agentName(a.agentId || null)}</TableCell>
                      <TableCell className="text-right tabular-nums">{a.sent}</TableCell>
                      <TableCell className="text-right tabular-nums">{a.responses}</TableCell>
                      <TableCell className="text-right tabular-nums">{a.average === null ? '—' : a.average.toLocaleString(appLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                      <TableCell className="text-right tabular-nums">{a.satisfied === null ? '—' : formatPercent(a.satisfied, 0)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">{t('recent')}</h2>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('csv.contact')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('csv.agent')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('csv.closedAt')}</TableHead>
                    <TableHead>{t('csv.score')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice(0, 100).map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <Link href={`/inbox?c=${r.conversation_id}`} className="font-medium text-foreground hover:text-primary">
                          {r.contact?.name || phoneOut(r.contact?.phone) || t('unknownContact')}
                        </Link>
                        {r.auto_resolved && <p className="text-xs text-muted-foreground">{t('autoResolvedBadge')}</p>}
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">{agentName(r.agent_id)}</TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                        {format(new Date(r.closed_at), 'd MMM yyyy, HH:mm', { locale: dateLocale })}
                      </TableCell>
                      <TableCell className="text-sm">
                        {r.score !== null ? (
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            {r.score} <Star className="h-3 w-3 fill-amber-400 text-amber-700 dark:text-amber-400" aria-hidden />
                          </span>
                        ) : r.send_error ? (
                          <span className="text-red-600 dark:text-red-400" title={r.send_error}>{t('status.failed')}</span>
                        ) : r.sent_at ? (
                          <span className="text-muted-foreground">{t('status.waiting')}</span>
                        ) : (
                          <span className="text-muted-foreground">{t('status.queued')}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
