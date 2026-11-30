'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Zap } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

/**
 * "Connect with Facebook" — Meta WhatsApp Embedded Signup.
 *
 * Renders nothing unless NEXT_PUBLIC_META_APP_ID and
 * NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID are set at build time.
 * The popup yields an OAuth `code` (FB.login callback) and, separately,
 * the chosen phone_number_id / waba_id (a postMessage from facebook.com).
 * Once both arrive we POST them to /api/whatsapp/embedded-signup.
 */

const APP_ID = process.env.NEXT_PUBLIC_META_APP_ID ?? '';
const CONFIG_ID = process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID ?? '';
const SDK_SRC = 'https://connect.facebook.net/en_US/sdk.js';

interface FbLoginResponse {
  authResponse?: { code?: string } | null;
  status?: string;
}
interface FbSdk {
  init: (opts: Record<string, unknown>) => void;
  login: (
    cb: (r: FbLoginResponse) => void,
    opts: Record<string, unknown>
  ) => void;
}
declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

function loadSdk(): Promise<FbSdk> {
  return new Promise((resolve, reject) => {
    if (window.FB) return resolve(window.FB);
    window.fbAsyncInit = () => {
      if (!window.FB) return reject(new Error('FB SDK missing'));
      window.FB.init({
        appId: APP_ID,
        autoLogAppEvents: true,
        xfbml: false,
        version: 'v21.0',
      });
      resolve(window.FB);
    };
    if (!document.querySelector(`script[src="${SDK_SRC}"]`)) {
      const s = document.createElement('script');
      s.src = SDK_SRC;
      s.async = true;
      s.defer = true;
      s.crossOrigin = 'anonymous';
      s.onerror = () => reject(new Error('FB SDK failed to load'));
      document.body.appendChild(s);
    }
  });
}

export function embeddedSignupEnabled(): boolean {
  return Boolean(APP_ID && CONFIG_ID);
}

export function EmbeddedSignupCard({
  disabled,
  onConnected,
}: {
  disabled?: boolean;
  onConnected: () => void | Promise<void>;
}) {
  const t = useTranslations('Settings.whatsapp.embeddedSignup');
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const session = useRef<{
    code?: string;
    phone_number_id?: string;
    waba_id?: string;
  }>({});

  // Meta posts the selected WABA / number from facebook.com.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      let host = '';
      try {
        host = new URL(event.origin).hostname;
      } catch {
        return;
      }
      if (host !== 'facebook.com' && !host.endsWith('.facebook.com')) return;
      let data: {
        type?: string;
        event?: string;
        data?: Record<string, string>;
      };
      try {
        data =
          typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (data.event === 'CANCEL') {
        setBusy(false);
        return;
      }
      if (data.data?.phone_number_id && data.data?.waba_id) {
        session.current.phone_number_id = data.data.phone_number_id;
        session.current.waba_id = data.data.waba_id;
        void maybeSubmit();
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // maybeSubmit reads refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitting = useRef(false);
  async function maybeSubmit() {
    const { code, phone_number_id, waba_id } = session.current;
    if (!code || !phone_number_id || !waba_id || submitting.current) return;
    submitting.current = true;
    try {
      const res = await fetch('/api/whatsapp/embedded-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, phone_number_id, waba_id }),
      });
      const body = (await res.json().catch(() => null)) as {
        saved?: boolean;
        registered?: boolean;
        pin?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.saved) {
        toast.error(body?.error ?? t('failed'));
      } else {
        toast.success(
          body.registered ? t('connected') : t('connectedNotRegistered')
        );
        if (body.pin) setPin(body.pin);
        await onConnected();
      }
    } catch {
      toast.error(t('failed'));
    } finally {
      submitting.current = false;
      session.current = {};
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    setPin(null);
    session.current = {};
    try {
      const FB = await loadSdk();
      FB.login(
        (response) => {
          const code = response.authResponse?.code;
          if (!code) {
            setBusy(false);
            return;
          }
          session.current.code = code;
          void maybeSubmit();
        },
        {
          config_id: CONFIG_ID,
          response_type: 'code',
          override_default_response_type: true,
          extras: { setup: {}, featureType: '', sessionInfoVersion: '3' },
        }
      );
    } catch {
      toast.error(t('sdkFailed'));
      setBusy(false);
    }
  }

  if (!embeddedSignupEnabled()) return null;

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle className="text-foreground flex items-center gap-2">
          <Zap className="text-primary size-4" />
          {t('title')}
        </CardTitle>
        <CardDescription className="text-muted-foreground">
          {t('description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button onClick={() => void start()} disabled={busy || disabled}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {busy ? t('connecting') : t('button')}
        </Button>
        {disabled && (
          <p className="text-muted-foreground text-xs">{t('adminOnly')}</p>
        )}
        {pin && (
          <div className="bg-muted text-foreground rounded-md px-3 py-2 text-sm">
            {t('pinNotice', { pin })}
          </div>
        )}
        <p className="text-muted-foreground text-xs">{t('manualHint')}</p>
      </CardContent>
    </Card>
  );
}
