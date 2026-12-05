'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { BarChart3, ExternalLink, Loader2 } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { SocialPlatform } from '@/lib/social/types';

import { PlatformIcon } from './platform-icon';

interface Metrics {
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reach: number | null;
  saves: number | null;
}

interface ResultRow {
  id: string;
  postId: string;
  platform: SocialPlatform;
  targetName: string;
  permalink: string | null;
  publishedAt: string;
  metrics: Metrics | null;
  metricsAt: string | null;
  caption: string;
}

const KEYS = ['likes', 'comments', 'shares', 'reach'] as const;
type Key = (typeof KEYS)[number];

type Totals = Record<Key, number | null> & { posts: number };

function total(rows: ResultRow[]): Totals {
  const out: Totals = {
    posts: new Set(rows.map((r) => r.postId)).size,
    likes: null,
    comments: null,
    shares: null,
    reach: null,
  };
  for (const r of rows) {
    for (const k of KEYS) {
      const v = r.metrics?.[k];
      if (typeof v === 'number') out[k] = (out[k] ?? 0) + v;
    }
  }
  return out;
}

const engagement = (m: Metrics | null) =>
  (m?.likes ?? 0) + (m?.comments ?? 0) + (m?.shares ?? 0) + (m?.saves ?? 0);

export function SocialAnalytics() {
  const t = useTranslations('Social.analytics');
  const locale = useLocale();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [rows, setRows] = useState<ResultRow[] | null>(null);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    setRows(null);
    const res = await fetch(`/api/social/analytics?days=${days}`, {
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as {
      results?: ResultRow[];
      statusCounts?: Record<string, number>;
    } | null;
    setRows(body?.results ?? []);
    setStatusCounts(body?.statusCounts ?? {});
  }, [days]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on period change
    void load();
  }, [load]);

  const fmt = (n: number | null) =>
    n === null ? '—' : n.toLocaleString(locale);

  const all = useMemo(() => total(rows ?? []), [rows]);
  const byPlatform = useMemo(() => {
    const groups = new Map<SocialPlatform, ResultRow[]>();
    for (const r of rows ?? []) {
      groups.set(r.platform, [...(groups.get(r.platform) ?? []), r]);
    }
    return [...groups.entries()].map(([platform, rs]) => ({
      platform,
      ...total(rs),
    }));
  }, [rows]);
  const top = useMemo(
    () =>
      [...(rows ?? [])]
        .filter((r) => r.metrics)
        .sort((a, b) => engagement(b.metrics) - engagement(a.metrics))
        .slice(0, 10),
    [rows]
  );
  const lastSync = useMemo(
    () =>
      (rows ?? [])
        .map((r) => r.metricsAt)
        .filter((x): x is string => !!x)
        .sort()
        .at(-1) ?? null,
    [rows]
  );

  const tiles: { key: 'posts' | Key; value: number | null }[] = [
    { key: 'posts', value: all.posts },
    { key: 'likes', value: all.likes },
    { key: 'comments', value: all.comments },
    { key: 'shares', value: all.shares },
    { key: 'reach', value: all.reach },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground flex items-center gap-2 text-2xl font-bold tracking-tight">
            <BarChart3 className="text-primary size-6" /> {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}
          </p>
        </div>
        <div
          className="border-border flex rounded-lg border p-0.5"
          role="tablist"
        >
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={days === d}
              onClick={() => setDays(d)}
              className={cn(
                'rounded-md px-3 py-1 text-sm transition-colors',
                days === d
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('lastDays', { days: d })}
            </button>
          ))}
        </div>
      </div>

      {rows === null ? (
        <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {tiles.map(({ key, value }) => (
              <Card key={key}>
                <CardContent className="p-4">
                  <p className="text-muted-foreground text-xs">
                    {t(`metric.${key}`)}
                  </p>
                  <p className="text-foreground mt-1 text-2xl font-semibold tabular-nums">
                    {fmt(value)}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          <p className="text-muted-foreground text-xs">
            {t('statusLine', {
              published: statusCounts.published ?? 0,
              partial: statusCounts.partial ?? 0,
              failed: statusCounts.failed ?? 0,
            })}{' '}
            ·{' '}
            {lastSync
              ? t('lastSync', {
                  when: new Date(lastSync).toLocaleString(locale, {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })
              : t('neverSynced')}
          </p>

          {rows.length === 0 ? (
            <Card>
              <CardContent className="text-muted-foreground py-10 text-center text-sm">
                {t('empty')}
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardContent className="overflow-x-auto p-0">
                  <table className="w-full text-sm">
                    <thead className="text-muted-foreground border-border border-b text-xs">
                      <tr>
                        <th className="px-4 py-2 text-left font-medium">
                          {t('platform')}
                        </th>
                        <th className="px-4 py-2 text-right font-medium">
                          {t('metric.posts')}
                        </th>
                        {KEYS.map((k) => (
                          <th
                            key={k}
                            className="px-4 py-2 text-right font-medium"
                          >
                            {t(`metric.${k}`)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {byPlatform.map((p) => (
                        <tr
                          key={p.platform}
                          className="border-border border-b last:border-0"
                        >
                          <td className="text-foreground flex items-center gap-2 px-4 py-2">
                            <PlatformIcon platform={p.platform} />
                            {t(`platformName.${p.platform}`)}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums">
                            {fmt(p.posts)}
                          </td>
                          {KEYS.map((k) => (
                            <td
                              key={k}
                              className="px-4 py-2 text-right tabular-nums"
                            >
                              {fmt(p[k])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              <h2 className="text-foreground pt-2 text-base font-semibold">
                {t('topPosts')}
              </h2>
              {top.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  {t('noMetrics')}
                </p>
              ) : (
                <Card>
                  <CardContent className="overflow-x-auto p-0">
                    <table className="w-full text-sm">
                      <thead className="text-muted-foreground border-border border-b text-xs">
                        <tr>
                          <th className="px-4 py-2 text-left font-medium">
                            {t('post')}
                          </th>
                          {KEYS.map((k) => (
                            <th
                              key={k}
                              className="px-4 py-2 text-right font-medium"
                            >
                              {t(`metric.${k}`)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {top.map((r) => (
                          <tr
                            key={r.id}
                            className="border-border border-b last:border-0"
                          >
                            <td className="max-w-md px-4 py-2">
                              <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
                                <PlatformIcon platform={r.platform} />
                                {r.targetName} ·{' '}
                                {new Date(r.publishedAt).toLocaleDateString(
                                  locale,
                                  { day: 'numeric', month: 'short' }
                                )}
                                {r.permalink && (
                                  <a
                                    href={r.permalink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-primary"
                                    aria-label={t('openPost')}
                                  >
                                    <ExternalLink className="size-3" />
                                  </a>
                                )}
                              </div>
                              <p className="text-foreground truncate">
                                {r.caption || t('mediaOnly')}
                              </p>
                            </td>
                            {KEYS.map((k) => (
                              <td
                                key={k}
                                className="px-4 py-2 text-right tabular-nums"
                              >
                                {fmt(r.metrics?.[k] ?? null)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              )}
            </>
          )}
          <p className="text-muted-foreground text-xs">{t('footnote')}</p>
        </>
      )}
    </div>
  );
}
