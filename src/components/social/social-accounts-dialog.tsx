'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FB_APP_ID, loadFacebookSdk } from '@/lib/meta-channels/fb-sdk';
import type { SocialAccountSummary } from '@/lib/social/types';

import { PlatformIcon } from './platform-icon';

// Publishing, comments and insights need these on top of the
// messaging scopes.
const PUBLISH_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'pages_read_user_content',
  'pages_manage_engagement',
  'pages_manage_metadata',
  'pages_messaging',
  'read_insights',
  'business_management',
  'instagram_basic',
  'instagram_content_publish',
  'instagram_manage_comments',
  'instagram_manage_insights',
  'instagram_manage_messages',
].join(',');

interface PageOption {
  id: string;
  name: string;
  instagram: { id: string; username: string | null } | null;
}

export function SocialAccountsDialog({
  open,
  onOpenChange,
  accounts,
  fbLoginEnabled,
  canManage,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: SocialAccountSummary[];
  fbLoginEnabled: boolean;
  canManage: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations('Social.accounts');
  const [busy, setBusy] = useState(false);
  const [userToken, setUserToken] = useState<string | null>(null);
  const [pages, setPages] = useState<PageOption[] | null>(null);
  const [botToken, setBotToken] = useState('');
  const [chat, setChat] = useState('');

  async function call(
    init: RequestInit,
    query = ''
  ): Promise<Record<string, unknown> | null> {
    setBusy(true);
    try {
      const res = await fetch(`/api/social/accounts${query}`, {
        headers: { 'Content-Type': 'application/json' },
        ...init,
      });
      const body = (await res.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!res.ok) {
        toast.error((body?.error as string) ?? t('failed'));
        return null;
      }
      return body ?? {};
    } finally {
      setBusy(false);
    }
  }

  async function startFacebook() {
    try {
      const FB = await loadFacebookSdk();
      FB.login(
        (r) => {
          const token = r.authResponse?.accessToken;
          if (!token) return;
          setUserToken(token);
          void call({
            method: 'POST',
            body: JSON.stringify({ action: 'pages', userAccessToken: token }),
          }).then((b) => b && setPages((b.pages as PageOption[]) ?? []));
        },
        { scope: PUBLISH_SCOPES }
      );
    } catch {
      toast.error(t('sdkFailed'));
    }
  }

  async function connectPage(
    page: PageOption,
    platforms: ('facebook' | 'instagram')[]
  ) {
    const ok = await call({
      method: 'POST',
      body: JSON.stringify({
        action: 'connect',
        userAccessToken: userToken,
        pageId: page.id,
        platforms,
      }),
    });
    if (ok) {
      toast.success(t('connected'));
      onChanged();
    }
  }

  async function connectTelegram(e: React.FormEvent) {
    e.preventDefault();
    const ok = await call({
      method: 'POST',
      body: JSON.stringify({ action: 'telegram', botToken, chat }),
    });
    if (ok) {
      toast.success(t('connected'));
      setBotToken('');
      setChat('');
      onChanged();
    }
  }

  async function disconnect(a: SocialAccountSummary) {
    if (!window.confirm(t('confirmDisconnect', { name: a.name }))) return;
    if (await call({ method: 'DELETE' }, `?id=${a.id}`)) onChanged();
  }

  const connected = (platform: string, id: string) =>
    accounts.some((a) => a.platform === platform && a.external_id === id);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <section className="space-y-2">
          <h3 className="text-foreground text-sm font-semibold">
            {t('connectedTitle')}
          </h3>
          {accounts.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('none')}</p>
          ) : (
            <ul className="divide-border border-border divide-y rounded-lg border">
              {accounts.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center gap-2 px-3 py-2 text-sm"
                >
                  <PlatformIcon platform={a.platform} className="size-4" />
                  <span className="text-foreground min-w-0 flex-1 truncate">
                    {a.platform === 'instagram' && a.username
                      ? `@${a.username}`
                      : a.name}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {t(`platform.${a.platform}`)}
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      aria-label={t('disconnect')}
                      onClick={() => void disconnect(a)}
                      className="text-muted-foreground hover:text-destructive p-1"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {!canManage ? (
          <p className="text-muted-foreground text-sm">{t('adminOnly')}</p>
        ) : (
          <>
            <section className="border-border space-y-2 rounded-lg border p-3">
              <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                <PlatformIcon platform="facebook" />{' '}
                <PlatformIcon platform="instagram" /> {t('metaTitle')}
              </h3>
              <p className="text-muted-foreground text-xs">{t('metaHint')}</p>
              {!fbLoginEnabled || !FB_APP_ID ? (
                <p className="text-xs text-amber-600">{t('fbNotConfigured')}</p>
              ) : pages === null ? (
                <Button
                  size="sm"
                  onClick={() => void startFacebook()}
                  disabled={busy}
                >
                  {busy && <Loader2 className="size-3.5 animate-spin" />}{' '}
                  {t('continueFacebook')}
                </Button>
              ) : pages.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t('noPages')}</p>
              ) : (
                <ul className="space-y-2">
                  {pages.map((p) => (
                    <li
                      key={p.id}
                      className="bg-muted/40 space-y-1.5 rounded-md p-2 text-sm"
                    >
                      <p className="text-foreground font-medium">{p.name}</p>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy || connected('facebook', p.id)}
                          onClick={() => void connectPage(p, ['facebook'])}
                        >
                          <PlatformIcon platform="facebook" />{' '}
                          {connected('facebook', p.id)
                            ? t('alreadyConnected')
                            : t('addPage')}
                        </Button>
                        {p.instagram ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={
                              busy || connected('instagram', p.instagram.id)
                            }
                            onClick={() => void connectPage(p, ['instagram'])}
                          >
                            <PlatformIcon platform="instagram" />{' '}
                            {connected('instagram', p.instagram.id)
                              ? t('alreadyConnected')
                              : t('addInstagram', {
                                  username: p.instagram.username ?? '',
                                })}
                          </Button>
                        ) : (
                          <span className="text-muted-foreground self-center text-xs">
                            {t('noInstagram')}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <form
              onSubmit={connectTelegram}
              className="border-border space-y-2 rounded-lg border p-3"
            >
              <h3 className="text-foreground flex items-center gap-2 text-sm font-semibold">
                <PlatformIcon platform="telegram" /> {t('telegramTitle')}
              </h3>
              <p className="text-muted-foreground text-xs whitespace-pre-line">
                {t('telegramHint')}
              </p>
              <div className="grid gap-1">
                <Label htmlFor="tg-token">{t('botToken')}</Label>
                <Input
                  id="tg-token"
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder="123456789:AA…"
                  autoComplete="off"
                />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="tg-chat">{t('chat')}</Label>
                <Input
                  id="tg-chat"
                  value={chat}
                  onChange={(e) => setChat(e.target.value)}
                  placeholder="@namachannel"
                />
              </div>
              <Button
                size="sm"
                type="submit"
                disabled={busy || !botToken.trim() || !chat.trim()}
              >
                {busy && <Loader2 className="size-3.5 animate-spin" />}{' '}
                {t('connectTelegram')}
              </Button>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
