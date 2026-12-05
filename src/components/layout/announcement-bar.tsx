'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { ANNOUNCEMENT_COLUMNS, type Announcement } from '@/lib/announcements';
import { cn } from '@/lib/utils';

const DISMISSED_KEY = 'wacrm:dismissed-announcements';

function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeDismissed(ids: string[]) {
  try {
    // Keep the list short: old ids belong to expired announcements anyway.
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids.slice(-50)));
  } catch {
    // private mode / blocked storage — dismissal just won't persist
  }
}

const STYLE: Record<
  Announcement['level'],
  { box: string; icon: typeof Info; iconClass: string }
> = {
  info: {
    box: 'border-primary/30 bg-primary/5',
    icon: Info,
    iconClass: 'text-primary',
  },
  warning: {
    box: 'border-amber-500/40 bg-amber-500/10',
    icon: TriangleAlert,
    iconClass: 'text-amber-500',
  },
  success: {
    box: 'border-emerald-500/40 bg-emerald-500/10',
    icon: CheckCircle2,
    iconClass: 'text-emerald-500',
  },
};

/**
 * Platform announcements (migration 063) above every dashboard page.
 * RLS returns only active, in-window rows; each can be dismissed per
 * browser. Renders nothing when there is nothing to say.
 */
export function AnnouncementBar() {
  const t = useTranslations('Announcements');
  const [items, setItems] = useState<Announcement[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);

  useEffect(() => {
    // localStorage is only readable after mount (SSR); syncing it once here is intended.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDismissed(readDismissed());
    let cancelled = false;
    createClient()
      .from('announcements')
      .select(ANNOUNCEMENT_COLUMNS)
      .order('starts_at', { ascending: false })
      .limit(3)
      .then(({ data }) => {
        if (!cancelled && data) setItems(data as Announcement[]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = items.filter((a) => !dismissed.includes(a.id));
  if (visible.length === 0) return null;

  return (
    <div className="mb-4 space-y-2">
      {visible.map((a) => {
        const s = STYLE[a.level] ?? STYLE.info;
        const Icon = s.icon;
        const external = a.link_url?.startsWith('http');
        return (
          <div
            key={a.id}
            role="status"
            className={cn(
              'text-foreground flex items-start gap-3 rounded-lg border px-3 py-2 text-sm',
              s.box
            )}
          >
            <Icon className={cn('mt-0.5 size-4 shrink-0', s.iconClass)} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{a.title}</p>
              {a.body && (
                <p className="text-muted-foreground mt-0.5">{a.body}</p>
              )}
              {a.link_url && (
                <Link
                  href={a.link_url}
                  target={external ? '_blank' : undefined}
                  rel={external ? 'noopener noreferrer' : undefined}
                  className="text-primary mt-1 inline-block font-medium hover:underline"
                >
                  {a.link_label || t('learnMore')}
                </Link>
              )}
            </div>
            <button
              type="button"
              aria-label={t('dismiss')}
              onClick={() => {
                const next = [...dismissed, a.id];
                setDismissed(next);
                writeDismissed(next);
              }}
              className="text-muted-foreground hover:text-foreground rounded p-0.5"
            >
              <X className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
