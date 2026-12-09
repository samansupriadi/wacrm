'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { format } from 'date-fns';
import { Megaphone } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getDateLocale } from '@/i18n/date-locale';
import { cn } from '@/lib/utils';
import type { RecipientStatus } from '@/types';

const LIMIT = 10;

type BroadcastRef = { id: string; name: string; template_name: string };

interface Row {
  id: string;
  status: RecipientStatus;
  created_at: string;
  sent_at: string | null;
  error_message: string | null;
  broadcast: BroadcastRef | BroadcastRef[] | null;
}

const STATUS_STYLE: Record<RecipientStatus, string> = {
  pending: 'bg-muted text-muted-foreground',
  sent: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  delivered: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
  read: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  replied: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  failed: 'bg-red-500/10 text-red-700 dark:text-red-400',
};

/**
 * A contact's latest campaign messages (broadcast recipients), newest
 * first — what the contact already received before an agent replies.
 */
export function CampaignHistory({ contactId, className }: { contactId: string; className?: string }) {
  const t = useTranslations('Contacts.campaignHistory');
  const dateLocale = getDateLocale(useLocale());
  const [state, setState] = useState<{ contactId: string; rows: Row[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from('broadcast_recipients')
      .select('id, status, created_at, sent_at, error_message, broadcast:broadcasts(id, name, template_name)')
      .eq('contact_id', contactId)
      .order('created_at', { ascending: false })
      .limit(LIMIT)
      .then(({ data }) => {
        if (!cancelled) setState({ contactId, rows: (data as Row[] | null) ?? [] });
      });
    return () => {
      cancelled = true;
    };
  }, [contactId]);

  const rows = state?.contactId === contactId ? state.rows : null;

  return (
    <div className={className}>
      <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        <Megaphone className="h-3 w-3" />
        {t('title')}
      </div>
      <div className="mt-2 space-y-2">
        {rows === null ? (
          <div className="h-10 animate-pulse rounded-lg bg-muted" />
        ) : rows.length === 0 ? (
          <p className="px-1 text-xs text-muted-foreground">{t('empty')}</p>
        ) : (
          rows.map((row) => {
            const broadcast = Array.isArray(row.broadcast) ? row.broadcast[0] : row.broadcast;
            return (
              <div key={row.id} className="rounded-lg bg-muted px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                  {broadcast ? (
                    <Link
                      href={`/broadcasts/${broadcast.id}`}
                      className="min-w-0 truncate text-sm font-medium text-foreground hover:text-primary"
                    >
                      {broadcast.name}
                    </Link>
                  ) : (
                    <span className="text-sm text-muted-foreground">{t('deleted')}</span>
                  )}
                  <span
                    className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium', STATUS_STYLE[row.status])}
                    title={row.error_message ?? undefined}
                  >
                    {t(`status.${row.status}`)}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {broadcast?.template_name ? `${broadcast.template_name} · ` : ''}
                  {format(new Date(row.sent_at ?? row.created_at), 'd MMM yyyy', { locale: dateLocale })}
                </p>
              </div>
            );
          })
        )}
        {rows !== null && rows.length === LIMIT && (
          <p className="px-1 text-[11px] text-muted-foreground">{t('latestOnly', { count: LIMIT })}</p>
        )}
      </div>
    </div>
  );
}
