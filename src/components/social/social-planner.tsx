'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lightbulb,
  List,
  Loader2,
  Plus,
  RotateCw,
  Settings2,
  Share2,
  Trash2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useCan } from '@/hooks/use-can';
import { cn } from '@/lib/utils';
import type {
  PostMedia,
  PostStatus,
  SocialAccountSummary,
  SocialPlatform,
} from '@/lib/social/types';

import { PlatformIcon } from './platform-icon';
import { PostComposer } from './post-composer';
import { SocialAccountsDialog } from './social-accounts-dialog';

export interface SocialPostResult {
  id: string;
  social_account_id: string | null;
  platform: SocialPlatform;
  target_name: string;
  status: 'processing' | 'published' | 'failed';
  permalink: string | null;
  error: string | null;
  published_at: string | null;
}

export interface SocialPost {
  id: string;
  caption: string;
  media: PostMedia[];
  target_ids: string[];
  status: PostStatus;
  scheduled_at: string | null;
  published_at: string | null;
  created_at: string;
  social_post_results: SocialPostResult[];
}

type View = 'calendar' | 'list' | 'ideas';

const STATUS_STYLE: Record<PostStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  scheduled: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
  publishing:
    'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
  published:
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
  partial:
    'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
  failed: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
};

const postTime = (p: SocialPost) => p.scheduled_at ?? p.published_at ?? null;
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** Monday-first 6-week grid around `month`. */
function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(first);
  start.setDate(first.getDate() - offset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

export function SocialPlanner() {
  const t = useTranslations('Social');
  const locale = useLocale();
  const canWrite = useCan('send-messages');
  const canManage = useCan('edit-settings');

  const [view, setView] = useState<View>('calendar');
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [accounts, setAccounts] = useState<SocialAccountSummary[] | null>(null);
  const [fbLoginEnabled, setFbLoginEnabled] = useState(false);
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [composer, setComposer] = useState<{
    post: SocialPost | null;
    day: Date | null;
  } | null>(null);

  const grid = useMemo(() => monthGrid(month), [month]);

  const loadAccounts = useCallback(async () => {
    const res = await fetch('/api/social/accounts', { cache: 'no-store' });
    const body = (await res.json().catch(() => null)) as {
      accounts?: SocialAccountSummary[];
      fbLoginEnabled?: boolean;
    } | null;
    setAccounts(body?.accounts ?? []);
    setFbLoginEnabled(Boolean(body?.fbLoginEnabled));
  }, []);

  const loadPosts = useCallback(async () => {
    const from = grid[0];
    const to = new Date(grid[41]);
    to.setDate(to.getDate() + 1);
    const res = await fetch(
      `/api/social/posts?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`,
      { cache: 'no-store' }
    );
    if (!res.ok) {
      toast.error(t('loadFailed'));
      setPosts([]);
      return;
    }
    const body = (await res.json()) as { posts: SocialPost[] };
    setPosts(body.posts);
  }, [grid, t]);

  useEffect(() => {
    // Fetch on mount / month change; state is set after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAccounts();
  }, [loadAccounts]);
  useEffect(() => {
    // Fetch on mount / month change; state is set after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadPosts();
  }, [loadPosts]);

  // Instagram videos finish in the background — refresh while any post is in flight.
  useEffect(() => {
    if (!posts?.some((p) => p.status === 'publishing')) return;
    const id = window.setInterval(() => void loadPosts(), 15_000);
    return () => window.clearInterval(id);
  }, [posts, loadPosts]);

  const byId = useMemo(
    () => new Map((accounts ?? []).map((a) => [a.id, a])),
    [accounts]
  );
  const fmt = (
    iso: string | null,
    style: Intl.DateTimeFormatOptions = {
      dateStyle: 'medium',
      timeStyle: 'short',
    }
  ) => (iso ? new Date(iso).toLocaleString(locale, style) : '—');

  async function remove(p: SocialPost) {
    if (!window.confirm(t('confirmDelete'))) return;
    const res = await fetch(`/api/social/posts/${p.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const b = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      toast.error(b?.error ?? t('deleteFailed'));
      return;
    }
    void loadPosts();
  }

  async function retry(p: SocialPost) {
    const res = await fetch(`/api/social/posts/${p.id}/retry`, {
      method: 'POST',
    });
    const b = (await res.json().catch(() => null)) as {
      status?: string;
      error?: string;
    } | null;
    if (!res.ok) toast.error(b?.error ?? t('retryFailed'));
    else toast.success(t(`composer.result.${b?.status ?? 'publishing'}`));
    void loadPosts();
  }

  const open = (post: SocialPost | null, day: Date | null = null) => {
    if (!canWrite) return;
    setComposer({ post, day });
  };

  const editable = (p: SocialPost) =>
    ['draft', 'scheduled', 'failed'].includes(p.status);

  const Targets = ({ p }: { p: SocialPost }) => (
    <span className="flex items-center gap-1">
      {p.target_ids.map((id) => {
        const a = byId.get(id);
        return a ? <PlatformIcon key={id} platform={a.platform} /> : null;
      })}
    </span>
  );

  const ideas = (posts ?? []).filter((p) => p.status === 'draft');
  const listed = [...(posts ?? [])]
    .filter((p) => p.status !== 'draft')
    .sort((a, b) => (postTime(b) ?? '').localeCompare(postTime(a) ?? ''));
  const today = new Date();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Share2 className="text-primary size-6" /> {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setAccountsOpen(true)}>
            <Settings2 className="size-4" /> {t('manageAccounts')}
          </Button>
          {canWrite && (
            <Button onClick={() => open(null)}>
              <Plus className="size-4" /> {t('createPost')}
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {accounts === null ? (
          <Loader2 className="text-muted-foreground size-4 animate-spin" />
        ) : accounts.length === 0 ? (
          <button
            type="button"
            onClick={() => setAccountsOpen(true)}
            className="text-primary text-sm font-medium hover:underline"
          >
            {t('connectFirst')}
          </button>
        ) : (
          accounts.map((a) => (
            <span
              key={a.id}
              className="border-border bg-card text-foreground flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs"
            >
              <PlatformIcon platform={a.platform} />
              {a.platform === 'instagram' && a.username
                ? `@${a.username}`
                : a.name}
            </span>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="border-border flex rounded-lg border p-0.5"
          role="tablist"
        >
          {(
            [
              ['calendar', CalendarDays],
              ['list', List],
              ['ideas', Lightbulb],
            ] as const
          ).map(([v, Icon]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition-colors',
                view === v
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="size-3.5" /> {t(`views.${v}`)}
              {v === 'ideas' && ideas.length > 0 && (
                <span className="text-xs opacity-80">({ideas.length})</span>
              )}
            </button>
          ))}
        </div>
        {view !== 'ideas' && (
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('prevMonth')}
              onClick={() =>
                setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
              }
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="text-foreground min-w-36 text-center text-sm font-semibold">
              {month.toLocaleDateString(locale, {
                month: 'long',
                year: 'numeric',
              })}
            </span>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('nextMonth')}
              onClick={() =>
                setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
              }
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        )}
      </div>

      {posts === null ? (
        <Loader2 className="text-muted-foreground size-5 animate-spin" />
      ) : view === 'calendar' ? (
        <div className="border-border overflow-x-auto rounded-lg border">
          <div className="grid min-w-[720px] grid-cols-7">
            {grid.slice(0, 7).map((d) => (
              <div
                key={`h${d.getDay()}`}
                className="bg-muted/50 text-muted-foreground border-border border-b px-2 py-1.5 text-xs font-medium"
              >
                {d.toLocaleDateString(locale, { weekday: 'short' })}
              </div>
            ))}
            {grid.map((d) => {
              const dayPosts = (posts ?? []).filter((p) => {
                const iso = postTime(p);
                return iso && sameDay(new Date(iso), d);
              });
              const inMonth = d.getMonth() === month.getMonth();
              const past =
                d <
                new Date(
                  today.getFullYear(),
                  today.getMonth(),
                  today.getDate()
                );
              return (
                <div
                  key={d.toISOString()}
                  className={cn(
                    'border-border group min-h-28 border-r border-b p-1.5 [&:nth-child(7n)]:border-r-0',
                    !inMonth && 'bg-muted/30'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'flex size-6 items-center justify-center rounded-full text-xs',
                        sameDay(d, today)
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : inMonth
                            ? 'text-foreground'
                            : 'text-muted-foreground'
                      )}
                    >
                      {d.getDate()}
                    </span>
                    {canWrite && !past && (
                      <button
                        type="button"
                        aria-label={t('createOn', {
                          date: d.toLocaleDateString(locale, {
                            dateStyle: 'medium',
                          }),
                        })}
                        onClick={() => open(null, d)}
                        className="text-muted-foreground hover:text-primary rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
                      >
                        <Plus className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="mt-1 space-y-1">
                    {dayPosts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          editable(p) ? open(p) : setView('list')
                        }
                        className={cn(
                          'flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left text-[11px]',
                          STATUS_STYLE[p.status]
                        )}
                        title={p.caption}
                      >
                        <span className="shrink-0 font-medium">
                          {fmt(postTime(p), { timeStyle: 'short' })}
                        </span>
                        <Targets p={p} />
                        <span className="truncate">
                          {p.caption || t('mediaOnly')}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        (() => {
          const items = view === 'ideas' ? ideas : listed;
          if (items.length === 0) {
            return (
              <Card>
                <CardContent className="text-muted-foreground py-12 text-center text-sm">
                  {view === 'ideas' ? t('noIdeas') : t('noPosts')}
                </CardContent>
              </Card>
            );
          }
          return (
            <div className="space-y-3">
              {items.map((p) => (
                <Card key={p.id}>
                  <CardContent className="flex gap-4 p-4">
                    {p.media[0] && (
                      <div className="bg-muted size-20 shrink-0 overflow-hidden rounded-md">
                        {p.media[0].kind === 'image' ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.media[0].url}
                            alt=""
                            className="size-full object-cover"
                          />
                        ) : (
                          <div className="text-muted-foreground flex size-full items-center justify-center text-xs">
                            {t('video')}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-xs font-medium',
                            STATUS_STYLE[p.status]
                          )}
                        >
                          {t(`status.${p.status}`)}
                        </span>
                        <Targets p={p} />
                        <span className="text-muted-foreground text-xs">
                          {p.status === 'draft'
                            ? p.scheduled_at
                              ? t('plannedFor', { date: fmt(p.scheduled_at) })
                              : t('noDate')
                            : p.status === 'scheduled'
                              ? t('scheduledFor', { date: fmt(p.scheduled_at) })
                              : fmt(p.published_at ?? p.scheduled_at)}
                        </span>
                        {p.media.length > 1 && (
                          <span className="text-muted-foreground text-xs">
                            {t('mediaCount', { count: p.media.length })}
                          </span>
                        )}
                      </div>
                      <p className="text-foreground line-clamp-3 text-sm whitespace-pre-line">
                        {p.caption || t('mediaOnly')}
                      </p>
                      {p.social_post_results.length > 0 && (
                        <ul className="space-y-1 text-xs">
                          {p.social_post_results.map((r) => (
                            <li
                              key={r.id}
                              className="flex flex-wrap items-center gap-1.5"
                            >
                              <PlatformIcon platform={r.platform} />
                              <span className="text-foreground">
                                {r.target_name}
                              </span>
                              <span
                                className={cn(
                                  r.status === 'published'
                                    ? 'text-emerald-600'
                                    : r.status === 'failed'
                                      ? 'text-destructive'
                                      : 'text-amber-600'
                                )}
                              >
                                {t(`resultStatus.${r.status}`)}
                              </span>
                              {r.permalink && (
                                <a
                                  href={r.permalink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-primary inline-flex items-center gap-0.5 hover:underline"
                                >
                                  {t('view')}{' '}
                                  <ExternalLink className="size-3" />
                                </a>
                              )}
                              {r.error && (
                                <span className="text-muted-foreground">
                                  — {r.error}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {canWrite && (
                      <div className="flex shrink-0 flex-col gap-1">
                        {editable(p) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => open(p)}
                          >
                            {p.status === 'draft'
                              ? t('scheduleIdea')
                              : t('edit')}
                          </Button>
                        )}
                        {(p.status === 'failed' || p.status === 'partial') && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void retry(p)}
                          >
                            <RotateCw className="size-3.5" /> {t('retry')}
                          </Button>
                        )}
                        {p.status !== 'publishing' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void remove(p)}
                            aria-label={t('delete')}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          );
        })()
      )}

      <SocialAccountsDialog
        open={accountsOpen}
        onOpenChange={setAccountsOpen}
        accounts={accounts ?? []}
        fbLoginEnabled={fbLoginEnabled}
        canManage={canManage}
        onChanged={() => void loadAccounts()}
      />
      {composer && accounts && (
        <PostComposer
          key={composer.post?.id ?? `new-${composer.day?.toISOString() ?? ''}`}
          open
          onOpenChange={(o) => !o && setComposer(null)}
          accounts={accounts}
          post={composer.post}
          day={composer.day}
          onSaved={() => void loadPosts()}
        />
      )}
    </div>
  );
}
