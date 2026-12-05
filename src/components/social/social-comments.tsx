'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Check,
  ExternalLink,
  EyeOff,
  Eye,
  Loader2,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { useCan } from '@/hooks/use-can';
import { cn } from '@/lib/utils';

import { PlatformIcon } from './platform-icon';

type StatusFilter = 'new' | 'done' | 'all';
type PlatformFilter = 'all' | 'facebook' | 'instagram';

interface SocialComment {
  id: string;
  platform: 'facebook' | 'instagram';
  external_id: string;
  author_name: string;
  text: string;
  commented_at: string;
  is_hidden: boolean;
  status: 'new' | 'done';
  social_posts: { caption: string } | null;
  social_post_results: { target_name: string; permalink: string | null } | null;
  social_accounts: { name: string; username: string | null } | null;
  object_caption: string | null;
  object_permalink: string | null;
  rule_id: string | null;
  auto_replied_at: string | null;
  auto_error: string | null;
}

interface OwnReply {
  id: string;
  parent_external_id: string;
  text: string;
  commented_at: string;
  author_name: string;
}

export function SocialComments() {
  const t = useTranslations('Social.comments');
  const locale = useLocale();
  const canWrite = useCan('send-messages');

  const initial = useSearchParams().get('status');
  const [status, setStatus] = useState<StatusFilter>(
    initial === 'done' || initial === 'all' ? initial : 'new'
  );
  const [platform, setPlatform] = useState<PlatformFilter>('all');
  const [comments, setComments] = useState<SocialComment[] | null>(null);
  const [replies, setReplies] = useState<OwnReply[]>([]);
  const [newCount, setNewCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [openReply, setOpenReply] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const q = new URLSearchParams({ status });
    if (platform !== 'all') q.set('platform', platform);
    const res = await fetch(`/api/social/comments?${q}`, { cache: 'no-store' });
    const body = (await res.json().catch(() => null)) as {
      comments?: SocialComment[];
      replies?: OwnReply[];
      newCount?: number;
    } | null;
    if (!res.ok) {
      toast.error(t('loadFailed'));
      setComments([]);
      return;
    }
    setComments(body?.comments ?? []);
    setReplies(body?.replies ?? []);
    setNewCount(body?.newCount ?? 0);
  }, [status, platform, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function sync() {
    setSyncing(true);
    try {
      const res = await fetch('/api/social/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync' }),
      });
      const body = (await res.json().catch(() => null)) as {
        synced?: number;
        failed?: number;
        errors?: string[];
        error?: string;
      } | null;
      if (!res.ok) {
        toast.error(body?.error ?? t('syncFailed'));
      } else if (body?.failed) {
        toast.warning(
          t('syncPartial', {
            synced: body.synced ?? 0,
            failed: body.failed,
            reason: body.errors?.[0] ?? '',
          })
        );
      } else {
        toast.success(t('synced', { count: body?.synced ?? 0 }));
      }
      await load();
    } finally {
      setSyncing(false);
    }
  }

  async function act(
    c: SocialComment,
    action: 'reply' | 'hide' | 'unhide' | 'done' | 'reopen' | 'suggest',
    message?: string
  ): Promise<Record<string, unknown> | null> {
    setBusy(`${c.id}:${action}`);
    try {
      const res = await fetch(`/api/social/comments/${c.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, message }),
      });
      const body = (await res.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!res.ok) {
        toast.error((body?.error as string) ?? t('actionFailed'));
        return null;
      }
      return body ?? {};
    } finally {
      setBusy(null);
    }
  }

  async function sendReply(c: SocialComment) {
    const ok = await act(c, 'reply', draft.trim());
    if (ok) {
      toast.success(t('replied'));
      setOpenReply(null);
      setDraft('');
      await load();
    }
  }

  async function suggest(c: SocialComment) {
    const body = await act(c, 'suggest');
    if (body?.reply) setDraft(body.reply as string);
  }

  const when = (iso: string) =>
    new Date(iso).toLocaleString(locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground flex items-center gap-2 text-2xl font-bold tracking-tight">
            <MessageCircle className="text-primary size-6" /> {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => void sync()}
          disabled={syncing || !canWrite}
        >
          {syncing ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}{' '}
          {t('syncNow')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div
          className="border-border flex rounded-lg border p-0.5"
          role="tablist"
        >
          {(['new', 'done', 'all'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={status === s}
              onClick={() => setStatus(s)}
              className={cn(
                'rounded-md px-3 py-1 text-sm transition-colors',
                status === s
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(`filter.${s}`)}
              {s === 'new' && newCount > 0 && (
                <span className="ml-1 text-xs opacity-80">({newCount})</span>
              )}
            </button>
          ))}
        </div>
        <div className="border-border flex rounded-lg border p-0.5">
          {(['all', 'facebook', 'instagram'] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={platform === p}
              onClick={() => setPlatform(p)}
              className={cn(
                'flex items-center gap-1 rounded-md px-3 py-1 text-sm transition-colors',
                platform === p
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {p !== 'all' && <PlatformIcon platform={p} />}
              {t(`platform.${p}`)}
            </button>
          ))}
        </div>
      </div>

      {comments === null ? (
        <Loader2 className="text-muted-foreground mx-auto size-5 animate-spin" />
      ) : comments.length === 0 ? (
        <Card>
          <CardContent className="text-muted-foreground space-y-1 py-10 text-center text-sm">
            <p className="text-foreground font-medium">
              {status === 'new' ? t('emptyNew') : t('empty')}
            </p>
            <p>{t('emptyHint')}</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-3">
          {comments.map((c) => {
            const mine = replies.filter(
              (r) => r.parent_external_id === c.external_id
            );
            const permalink =
              c.social_post_results?.permalink ?? c.object_permalink;
            const caption = c.social_posts?.caption ?? c.object_caption;
            const target =
              c.social_post_results?.target_name ??
              (c.social_accounts
                ? c.platform === 'instagram' && c.social_accounts.username
                  ? `@${c.social_accounts.username}`
                  : c.social_accounts.name
                : null);
            return (
              <li key={c.id}>
                <Card className={cn(c.status === 'done' && 'opacity-80')}>
                  <CardContent className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <PlatformIcon platform={c.platform} />
                      <span className="text-foreground text-sm font-semibold">
                        {c.author_name || t('someone')}
                      </span>
                      <span className="text-muted-foreground">
                        {when(c.commented_at)}
                      </span>
                      {target && (
                        <span className="text-muted-foreground">
                          · {target}
                        </span>
                      )}
                      {c.auto_replied_at && (
                        <span className="bg-primary/10 text-primary rounded px-1.5 py-0.5">
                          {t('autoReplied')}
                        </span>
                      )}
                      {c.auto_error && (
                        <span
                          className="rounded bg-red-100 px-1.5 py-0.5 text-red-800 dark:bg-red-950 dark:text-red-200"
                          title={c.auto_error}
                        >
                          {t('autoFailed')}
                        </span>
                      )}
                      {c.is_hidden && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                          {t('hidden')}
                        </span>
                      )}
                      {c.status === 'done' && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                          {t('done')}
                        </span>
                      )}
                    </div>
                    <p className="text-foreground text-sm whitespace-pre-wrap">
                      {c.text}
                    </p>
                    {(caption || permalink) && (
                      <p className="text-muted-foreground flex items-center gap-1 truncate text-xs">
                        {t('onPost')}:{' '}
                        <span className="truncate italic">
                          {caption ? caption.slice(0, 120) : t('untitledPost')}
                        </span>
                        {permalink && (
                          <a
                            href={permalink}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary shrink-0"
                            aria-label={t('openPost')}
                          >
                            <ExternalLink className="size-3" />
                          </a>
                        )}
                      </p>
                    )}
                    {mine.length > 0 && (
                      <ul className="border-primary/40 space-y-1 border-l-2 pl-3">
                        {mine.map((r) => (
                          <li key={r.id} className="text-sm">
                            <span className="text-foreground font-medium">
                              {r.author_name}
                            </span>{' '}
                            <span className="text-muted-foreground text-xs">
                              {when(r.commented_at)}
                            </span>
                            <p className="text-foreground whitespace-pre-wrap">
                              {r.text}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}

                    {canWrite && openReply === c.id && (
                      <div className="space-y-2">
                        <Textarea
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          placeholder={t('replyPlaceholder')}
                          maxLength={2000}
                          rows={3}
                          autoFocus
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            onClick={() => void sendReply(c)}
                            disabled={!draft.trim() || busy !== null}
                          >
                            {busy === `${c.id}:reply` ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Send className="size-3.5" />
                            )}{' '}
                            {t('send')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void suggest(c)}
                            disabled={busy !== null}
                          >
                            {busy === `${c.id}:suggest` ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="size-3.5" />
                            )}{' '}
                            {t('suggest')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setOpenReply(null);
                              setDraft('');
                            }}
                          >
                            {t('cancel')}
                          </Button>
                        </div>
                      </div>
                    )}

                    {canWrite && openReply !== c.id && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setOpenReply(c.id);
                            setDraft('');
                          }}
                        >
                          <MessageCircle className="size-3.5" /> {t('reply')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() =>
                            void act(c, c.is_hidden ? 'unhide' : 'hide').then(
                              (ok) => ok && load()
                            )
                          }
                        >
                          {c.is_hidden ? (
                            <Eye className="size-3.5" />
                          ) : (
                            <EyeOff className="size-3.5" />
                          )}{' '}
                          {c.is_hidden ? t('unhide') : t('hide')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy !== null}
                          onClick={() =>
                            void act(
                              c,
                              c.status === 'done' ? 'reopen' : 'done'
                            ).then((ok) => ok && load())
                          }
                        >
                          {c.status === 'done' ? (
                            <RotateCcw className="size-3.5" />
                          ) : (
                            <Check className="size-3.5" />
                          )}{' '}
                          {c.status === 'done' ? t('reopen') : t('markDone')}
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
