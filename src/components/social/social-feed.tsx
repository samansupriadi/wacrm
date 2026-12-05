'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Bot,
  Download,
  ExternalLink,
  Heart,
  Loader2,
  MessageCircle,
  Newspaper,
  RefreshCw,
} from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useCan } from '@/hooks/use-can';
import type { SocialAccountSummary } from '@/lib/social/types';
import { cn } from '@/lib/utils';

import { PlatformIcon } from './platform-icon';

interface FeedItem {
  id: string;
  caption: string;
  createdAt: string;
  permalink: string | null;
  imageUrl: string | null;
  mediaType: string | null;
  likes: number | null;
  comments: number | null;
  fromApp: boolean;
  inInbox: number;
}

export function SocialFeed() {
  const t = useTranslations('Social.feed');
  const locale = useLocale();
  const canWrite = useCan('send-messages');
  const canManage = useCan('edit-settings');

  const [accounts, setAccounts] = useState<SocialAccountSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pulling, setPulling] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/social/accounts', { cache: 'no-store' });
      const body = (await res.json().catch(() => null)) as {
        accounts?: SocialAccountSummary[];
      } | null;
      const list = (body?.accounts ?? []).filter(
        (a) => a.platform === 'facebook' || a.platform === 'instagram'
      );
      setAccounts(list);
      setSelected((s) => s ?? list[0]?.id ?? null);
    })();
  }, []);

  const load = useCallback(async () => {
    if (!selected) return;
    setItems(null);
    setError(null);
    const res = await fetch(`/api/social/feed?accountId=${selected}`, {
      cache: 'no-store',
    });
    const body = (await res.json().catch(() => null)) as {
      items?: FeedItem[];
      error?: string;
    } | null;
    if (!res.ok) {
      setError(body?.error ?? t('loadFailed'));
      setItems([]);
      return;
    }
    setItems(body?.items ?? []);
  }, [selected, t]);

  useEffect(() => {
     
    void load();
  }, [load]);

  async function pull(item: FeedItem) {
    if (!selected) return;
    setPulling(item.id);
    try {
      const res = await fetch('/api/social/feed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selected,
          objectId: item.id,
          caption: item.caption,
          permalink: item.permalink,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        pulled?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        toast.error(body?.error ?? t('pullFailed'));
        return;
      }
      toast.success(t('pulled', { count: body?.pulled ?? 0 }));
      await load();
    } finally {
      setPulling(null);
    }
  }

  const account = accounts?.find((a) => a.id === selected) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Newspaper className="text-primary size-6" /> {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => void load()}
          disabled={!selected || items === null}
        >
          <RefreshCw className="size-4" /> {t('refresh')}
        </Button>
      </div>

      {accounts === null ? (
        <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
      ) : accounts.length === 0 ? (
        <Card>
          <CardContent className="text-muted-foreground py-10 text-center text-sm">
            {t('noAccounts')}{' '}
            <Link href="/social" className="text-primary hover:underline">
              {t('connect')}
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {accounts.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={selected === a.id}
                onClick={() => setSelected(a.id)}
                className={cn(
                  'flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors',
                  selected === a.id
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border text-muted-foreground hover:text-foreground'
                )}
              >
                <PlatformIcon platform={a.platform} />
                {a.platform === 'instagram' && a.username
                  ? `@${a.username}`
                  : a.name}
              </button>
            ))}
          </div>

          {error && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
              {error}
            </p>
          )}

          {items === null ? (
            <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
          ) : items.length === 0 && !error ? (
            <Card>
              <CardContent className="text-muted-foreground py-10 text-center text-sm">
                {t('empty')}
              </CardContent>
            </Card>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((item) => (
                <li key={item.id}>
                  <Card className="flex h-full flex-col overflow-hidden">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Meta CDN URL
                      <img
                        src={item.imageUrl}
                        alt=""
                        className="bg-muted aspect-video w-full object-cover"
                        loading="lazy"
                      />
                    ) : null}
                    <CardContent className="flex flex-1 flex-col gap-2 p-4">
                      <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                        {account && (
                          <PlatformIcon platform={account.platform} />
                        )}
                        {new Date(item.createdAt).toLocaleString(locale, {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {item.mediaType === 'VIDEO' && (
                          <span>· {t('video')}</span>
                        )}
                        {item.fromApp && (
                          <span className="bg-primary/10 text-primary rounded px-1.5 py-0.5">
                            {t('fromApp')}
                          </span>
                        )}
                      </div>
                      <p className="text-foreground line-clamp-4 text-sm whitespace-pre-wrap">
                        {item.caption || t('noCaption')}
                      </p>
                      <div className="text-muted-foreground mt-auto flex items-center gap-3 pt-1 text-xs">
                        <span className="flex items-center gap-1">
                          <Heart className="size-3.5" /> {item.likes ?? '—'}
                        </span>
                        <span className="flex items-center gap-1">
                          <MessageCircle className="size-3.5" />{' '}
                          {item.comments ?? '—'}
                        </span>
                        {item.inInbox > 0 && (
                          <Link
                            href="/social/comments?status=all"
                            className="text-primary hover:underline"
                          >
                            {t('inInbox', { count: item.inInbox })}
                          </Link>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {canWrite && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pulling !== null}
                            onClick={() => void pull(item)}
                          >
                            {pulling === item.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Download className="size-3.5" />
                            )}{' '}
                            {t('pull')}
                          </Button>
                        )}
                        {canManage && (
                          <Link
                            href={`/social/rules?object=${encodeURIComponent(item.id)}&account=${selected}`}
                            className={buttonVariants({
                              size: 'sm',
                              variant: 'ghost',
                            })}
                          >
                            <Bot className="size-3.5" /> {t('autoReply')}
                          </Link>
                        )}
                        {item.permalink && (
                          <a
                            href={item.permalink}
                            target="_blank"
                            rel="noreferrer"
                            className={buttonVariants({
                              size: 'sm',
                              variant: 'ghost',
                            })}
                          >
                            <ExternalLink className="size-3.5" /> {t('open')}
                          </a>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
          <p className="text-muted-foreground text-xs">{t('footnote')}</p>
        </>
      )}
    </div>
  );
}
