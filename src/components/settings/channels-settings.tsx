'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { LogIn, Loader2, Unplug } from 'lucide-react';
import { ChannelIcon } from '@/components/channels/channel-icon';

import { useAuth } from '@/hooks/use-auth';
import { loadFacebookSdk } from '@/lib/meta-channels/fb-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';

type Channel = 'instagram' | 'messenger';

interface Connected {
  channel: Channel;
  page_id: string;
  page_name: string | null;
  ig_username: string | null;
}
interface PageOption {
  id: string;
  name: string;
  instagram: { id: string; username: string | null } | null;
}

const LOGIN_SCOPES = [
  'pages_show_list',
  'pages_messaging',
  'pages_manage_metadata',
  'business_management',
  'instagram_basic',
  'instagram_manage_messages',
].join(',');

/**
 * Settings → Instagram & Messenger (migration 066). Connect a Facebook
 * Page for Messenger and/or the Instagram professional account linked
 * to it, via Facebook Login or a pasted Page access token.
 */
export function ChannelsSettings() {
  const t = useTranslations('Channels');
  const { canEditSettings } = useAuth();
  const [connected, setConnected] = useState<Connected[] | null>(null);
  const [fbLogin, setFbLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [userToken, setUserToken] = useState<string | null>(null);
  const [pages, setPages] = useState<PageOption[] | null>(null);
  const [manual, setManual] = useState({ pageId: '', token: '' });
  const [pick, setPick] = useState<Record<Channel, boolean>>({
    messenger: true,
    instagram: true,
  });

  const load = useCallback(async () => {
    const res = await fetch('/api/meta-channels', { cache: 'no-store' });
    if (!res.ok) return setConnected([]);
    const body = (await res.json()) as {
      channels: Connected[];
      fbLoginEnabled: boolean;
    };
    setConnected(body.channels);
    setFbLogin(body.fbLoginEnabled);
  }, []);

  useEffect(() => {
    if (canEditSettings) void load();
  }, [canEditSettings, load]);

  const chosen = (Object.keys(pick) as Channel[]).filter((c) => pick[c]);

  async function post(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch('/api/meta-channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (!res.ok) {
        toast.error((body?.error as string) ?? t('failed'));
        return null;
      }
      return body;
    } finally {
      setBusy(false);
    }
  }

  async function startLogin() {
    try {
      const FB = await loadFacebookSdk();
      FB.login(
        (r) => {
          const token = r.authResponse?.accessToken;
          if (!token) return;
          setUserToken(token);
          void post({ action: 'pages', userAccessToken: token }).then((b) => {
            if (b) setPages((b.pages as PageOption[]) ?? []);
          });
        },
        { scope: LOGIN_SCOPES }
      );
    } catch {
      toast.error(t('sdkFailed'));
    }
  }

  async function connectPage(page: PageOption) {
    const channels = chosen.filter((c) => c !== 'instagram' || page.instagram);
    if (channels.length === 0) return toast.error(t('chooseChannel'));
    const ok = await post({
      action: 'connect',
      userAccessToken: userToken,
      pageId: page.id,
      channels,
    });
    if (ok) {
      toast.success(t('connected'));
      setPages(null);
      setUserToken(null);
      void load();
    }
  }

  async function connectManual() {
    if (chosen.length === 0) return toast.error(t('chooseChannel'));
    const ok = await post({
      action: 'manual',
      pageId: manual.pageId.trim(),
      pageAccessToken: manual.token.trim(),
      channels: chosen,
    });
    if (ok) {
      toast.success(t('connected'));
      setManual({ pageId: '', token: '' });
      void load();
    }
  }

  async function disconnect(channel: Channel) {
    if (
      !window.confirm(
        t('confirmDisconnect', { channel: t(`names.${channel}`) })
      )
    )
      return;
    const res = await fetch(`/api/meta-channels?channel=${channel}`, {
      method: 'DELETE',
    });
    if (!res.ok) toast.error(t('failed'));
    void load();
  }

  if (!canEditSettings) {
    return (
      <section>
        <SettingsPanelHead title={t('title')} description={t('description')} />
        <p className="text-muted-foreground text-sm">{t('adminOnly')}</p>
      </section>
    );
  }

  const byChannel = (c: Channel) =>
    connected?.find((x) => x.channel === c) ?? null;

  return (
    <section className="max-w-3xl space-y-4">
      <SettingsPanelHead title={t('title')} description={t('description')} />

      <div className="grid gap-4 sm:grid-cols-2">
        {(['messenger', 'instagram'] as const).map((c) => {
          const row = byChannel(c);
          return (
            <Card key={c}>
              <CardHeader>
                <CardTitle className="text-foreground flex items-center gap-2 text-base">
                  <ChannelIcon channel={c} className="size-4" />{' '}
                  {t(`names.${c}`)}
                </CardTitle>
                <CardDescription className="text-muted-foreground">
                  {!connected
                    ? '…'
                    : row
                      ? c === 'instagram'
                        ? t('connectedIg', {
                            username: row.ig_username ?? '—',
                            page: row.page_name ?? row.page_id,
                          })
                        : t('connectedPage', {
                            page: row.page_name ?? row.page_id,
                          })
                      : t('notConnected')}
                </CardDescription>
              </CardHeader>
              {row && (
                <CardContent>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void disconnect(c)}
                  >
                    <Unplug className="size-4" /> {t('disconnect')}
                  </Button>
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-foreground">{t('connectTitle')}</CardTitle>
          <CardDescription className="text-muted-foreground">
            {t('connectDesc')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="text-foreground flex flex-wrap gap-4 text-sm">
            {(['messenger', 'instagram'] as const).map((c) => (
              <label key={c} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={pick[c]}
                  onChange={(e) =>
                    setPick((p) => ({ ...p, [c]: e.target.checked }))
                  }
                />
                {t(`names.${c}`)}
              </label>
            ))}
          </div>

          {fbLogin && (
            <div className="space-y-3">
              <Button onClick={() => void startLogin()} disabled={busy}>
                {busy && !pages ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <LogIn className="size-4" />
                )}
                {t('loginButton')}
              </Button>
              {pages &&
                (pages.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    {t('noPages')}
                  </p>
                ) : (
                  <ul className="divide-border border-border divide-y rounded-lg border">
                    {pages.map((p) => (
                      <li
                        key={p.id}
                        className="flex flex-wrap items-center gap-3 p-3 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-foreground font-medium">
                            {p.name}
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {p.instagram
                              ? t('pageWithIg', {
                                  username:
                                    p.instagram.username ?? p.instagram.id,
                                })
                              : t('pageNoIg')}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => void connectPage(p)}
                        >
                          {t('choosePage')}
                        </Button>
                      </li>
                    ))}
                  </ul>
                ))}
            </div>
          )}

          <details
            className="border-border rounded-lg border p-3"
            open={!fbLogin}
          >
            <summary className="text-foreground cursor-pointer text-sm font-medium">
              {t('manualTitle')}
            </summary>
            <div className="mt-3 grid gap-3">
              <p className="text-muted-foreground text-xs">{t('manualHint')}</p>
              <div className="grid gap-1.5">
                <Label>{t('pageId')}</Label>
                <Input
                  value={manual.pageId}
                  inputMode="numeric"
                  onChange={(e) =>
                    setManual((m) => ({ ...m, pageId: e.target.value }))
                  }
                />
              </div>
              <div className="grid gap-1.5">
                <Label>{t('pageToken')}</Label>
                <Input
                  type="password"
                  value={manual.token}
                  onChange={(e) =>
                    setManual((m) => ({ ...m, token: e.target.value }))
                  }
                />
              </div>
              <Button
                variant="outline"
                disabled={busy || !manual.pageId || !manual.token}
                onClick={() => void connectManual()}
              >
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  t('manualButton')
                )}
              </Button>
            </div>
          </details>

          <p className="text-muted-foreground text-xs">{t('webhookHint')}</p>
        </CardContent>
      </Card>
    </section>
  );
}
