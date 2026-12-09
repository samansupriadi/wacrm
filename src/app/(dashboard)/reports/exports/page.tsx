'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { Download, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useContactMask } from '@/hooks/use-contact-mask';
import { getDateLocale } from '@/i18n/date-locale';
import { cn } from '@/lib/utils';
import { fetchAllPages } from '@/lib/supabase/paged-query';
import { datedFilename, downloadCsv, toCsv, type CsvValue } from '@/lib/export/csv';
import {
  EXPORT_KINDS,
  conversationCells,
  messageCells,
  one,
  recipientCells,
  stamp,
  type ConversationExportRow,
  type ExportKind,
  type MessageExportRow,
  type RecipientExportRow,
} from '@/lib/export/export-kinds';
import type { SlaReport } from '@/lib/reports/sla';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PeriodSelect, periodStart, type ReportPeriod } from '@/components/reports/period-select';
import { formatNumber } from '@/lib/app-locale';

interface ExportJob {
  id: string;
  user_id: string | null;
  kind: ExportKind;
  period_days: ReportPeriod;
  row_count: number;
  status: 'completed' | 'failed';
  error: string | null;
  created_at: string;
}

type Built = { header: string[]; rows: CsvValue[][] };

export default function ExportsPage() {
  const t = useTranslations('Reports.exports');
  const dateLocale = getDateLocale(useLocale());
  const { accountId, user } = useAuth();
  const { phone: phoneOut } = useContactMask();

  const [kind, setKind] = useState<ExportKind>('conversations');
  const [period, setPeriod] = useState<ReportPeriod>(30);
  const [running, setRunning] = useState<string | null>(null);
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [members, setMembers] = useState<Map<string, string>>(new Map());
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const supabase = createClient();
    Promise.all([
      supabase
        .from('export_jobs')
        .select('id, user_id, kind, period_days, row_count, status, error, created_at')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase.from('profiles').select('user_id, full_name').eq('account_id', accountId),
    ]).then(([jobRes, profileRes]) => {
      if (cancelled) return;
      setJobs((jobRes.data as ExportJob[]) ?? []);
      setMembers(
        new Map(
          ((profileRes.data as { user_id: string; full_name: string | null }[]) ?? []).map((p) => [
            p.user_id,
            p.full_name || t('unnamed'),
          ]),
        ),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, reloadKey, t]);

  const memberName = useCallback(
    (id: string | null) => (id ? (members.get(id) ?? t('formerMember')) : '—'),
    [members, t],
  );

  const build = useCallback(
    async (what: ExportKind, days: ReportPeriod): Promise<Built> => {
      const supabase = createClient();
      const since = periodStart(days);
      const cols = (keys: string[]) => keys.map((k) => t(`columns.${k}`));

      if (what === 'conversations') {
        const rows = await fetchAllPages<ConversationExportRow>((from, to) =>
          supabase
            .from('conversations')
            .select(
              'id, status, channel, assigned_agent_id, unread_count, created_at, last_message_at, closed_at, last_message_text, contact:contacts(name, phone)',
            )
            .gte('last_message_at', since)
            .order('last_message_at', { ascending: false })
            .order('id')
            .range(from, to),
        );
        return {
          header: cols(['id', 'contact', 'phone', 'channel', 'status', 'agent', 'unread', 'createdAt', 'lastMessageAt', 'closedAt', 'lastMessage']),
          rows: rows.map((r) => conversationCells(r, memberName, phoneOut)),
        };
      }

      if (what === 'messages') {
        const rows = await fetchAllPages<MessageExportRow>((from, to) =>
          supabase
            .from('messages')
            .select(
              'created_at, conversation_id, sender_type, sender_id, content_type, content_text, media_url, status, ai_generated, conversation:conversations(contact:contacts(name, phone))',
            )
            .gte('created_at', since)
            .order('created_at')
            .order('id')
            .range(from, to),
        );
        const sender = (r: MessageExportRow) =>
          r.sender_type === 'customer'
            ? t('sender.customer')
            : r.ai_generated
              ? t('sender.ai')
              : r.sender_type === 'agent'
                ? memberName(r.sender_id)
                : t('sender.bot');
        return {
          header: cols(['time', 'conversationId', 'contact', 'phone', 'sender', 'type', 'content', 'status']),
          rows: rows.map((r) => messageCells(r, sender, phoneOut)),
        };
      }

      if (what === 'broadcast_recipients') {
        const rows = await fetchAllPages<RecipientExportRow>((from, to) =>
          supabase
            .from('broadcast_recipients')
            .select(
              'status, created_at, sent_at, delivered_at, read_at, replied_at, error_message, broadcast:broadcasts(name, template_name), contact:contacts(name, phone)',
            )
            .gte('created_at', since)
            .order('created_at')
            .order('id')
            .range(from, to),
        );
        return {
          header: cols(['campaign', 'template', 'contact', 'phone', 'status', 'sentAt', 'deliveredAt', 'readAt', 'repliedAt', 'error']),
          rows: rows.map((r) => recipientCells(r, phoneOut)),
        };
      }

      if (what === 'sla_sessions') {
        const { data, error } = await supabase.rpc('sla_report', {
          p_days: days,
          p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
        if (error) throw new Error(error.message);
        const report = data as SlaReport;
        return {
          header: cols(['sessionStart', 'contact', 'phone', 'channel', 'agent', 'respondedBy', 'firstResponseMinutes', 'sla', 'closedAt']),
          rows: report.sessions.map((s) => [
            stamp(s.startedAt),
            s.contactName ?? '',
            phoneOut(s.contactPhone),
            s.channel ?? 'whatsapp',
            memberName(s.assignedAgentId),
            memberName(s.responderId),
            s.firstResponseMinutes === null ? '' : Math.round(s.firstResponseMinutes * 10) / 10,
            t(`sla.${s.sla}`),
            stamp(s.closedAt),
          ]),
        };
      }

      type CsatRow = {
        closed_at: string;
        agent_id: string | null;
        auto_resolved: boolean;
        sent_at: string | null;
        score: number | null;
        responded_at: string | null;
        send_error: string | null;
        contact: { name: string | null; phone: string | null } | { name: string | null; phone: string | null }[] | null;
      };
      const rows = await fetchAllPages<CsatRow>((from, to) =>
        supabase
          .from('csat_surveys')
          .select('closed_at, agent_id, auto_resolved, sent_at, score, responded_at, send_error, contact:contacts(name, phone)')
          .gte('created_at', since)
          .order('created_at')
          .order('id')
          .range(from, to),
      );
      return {
        header: cols(['closedAt', 'contact', 'phone', 'agent', 'autoResolved', 'sentAt', 'score', 'respondedAt', 'error']),
        rows: rows.map((r) => {
          const contact = one(r.contact);
          return [
            stamp(r.closed_at),
            contact?.name ?? '',
            phoneOut(contact?.phone),
            memberName(r.agent_id),
            r.auto_resolved ? t('yes') : t('no'),
            stamp(r.sent_at),
            r.score ?? '',
            stamp(r.responded_at),
            r.send_error ?? '',
          ];
        }),
      };
    },
    [memberName, phoneOut, t],
  );

  async function run(what: ExportKind, days: ReportPeriod, runKey: string) {
    if (!accountId || !user) return;
    setRunning(runKey);
    let rowCount = 0;
    let failure: string | null = null;
    try {
      const built = await build(what, days);
      rowCount = built.rows.length;
      downloadCsv(datedFilename(`${what.replace(/_/g, '-')}-${days}d`), toCsv(built.header, built.rows));
      toast.success(t('done', { count: rowCount }));
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
      toast.error(t('failed'));
    }
    await createClient()
      .from('export_jobs')
      .insert({
        account_id: accountId,
        user_id: user.id,
        kind: what,
        period_days: days,
        row_count: rowCount,
        status: failure ? 'failed' : 'completed',
        error: failure ? failure.slice(0, 500) : null,
      });
    setRunning(null);
    setReloadKey((k) => k + 1);
  }

  const kindOptions = useMemo(() => EXPORT_KINDS, []);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-foreground">{t('newExport')}</h2>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label={t('kindLabel')}>
          {kindOptions.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'rounded-lg border p-3 text-left transition-colors',
                kind === k ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
              )}
            >
              <p className="text-sm font-medium text-foreground">{t(`kinds.${k}.title`)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{t(`kinds.${k}.description`)}</p>
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <PeriodSelect value={period} onChange={setPeriod} />
          <Button onClick={() => void run(kind, period, 'new')} disabled={running !== null || !accountId}>
            {running === 'new' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {t('download')}
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t('note')}</p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{t('history')}</h2>
        {jobs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
            {t('emptyHistory')}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('when')}</TableHead>
                  <TableHead>{t('kindLabel')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('period')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('by')}</TableHead>
                  <TableHead className="text-right">{t('rows')}</TableHead>
                  <TableHead className="w-28" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => (
                  <TableRow key={job.id}>
                    <TableCell className="text-xs text-muted-foreground">
                      {format(new Date(job.created_at), 'd MMM yyyy, HH:mm', { locale: dateLocale })}
                    </TableCell>
                    <TableCell className="text-sm">
                      {t(`kinds.${job.kind}.title`)}
                      {job.status === 'failed' && (
                        <span className="ml-2 text-xs text-red-600 dark:text-red-400" title={job.error ?? undefined}>
                          {t('statusFailed')}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{t('lastDays', { days: job.period_days })}</TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{memberName(job.user_id)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(job.row_count)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={running !== null}
                        onClick={() => void run(job.kind, job.period_days, job.id)}
                        title={t('rerunHint')}
                      >
                        {running === job.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                        {t('rerun')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
