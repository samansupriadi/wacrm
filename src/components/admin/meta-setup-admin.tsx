'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  PlugZap,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface SetupData {
  appId: string | null;
  values: {
    appDomain: string;
    siteUrl: string;
    whatsappWebhook: string;
    metaWebhook: string;
    privacyUrl: string;
    termsUrl: string;
    dataDeletionUrl: string;
    verifyToken: string | null;
  };
  checks: {
    appSecret: boolean;
    verifyToken: boolean;
    appId: boolean;
    embeddedSignup: boolean;
    siteUrl: boolean;
  };
  activity: {
    lastWhatsAppInbound: string | null;
    lastSocialInbound: string | null;
    whatsappAccounts: number;
    socialChannels: number;
  };
}

type StepKey =
  | 'createApp'
  | 'appSecret'
  | 'basicSettings'
  | 'whatsappWebhook'
  | 'testNumber'
  | 'socialWebhook'
  | 'techProvider';

/**
 * Platform admin → "Meta connection": the one-time Meta App setup as a
 * checklist with live status, copy buttons and deep links into Meta.
 */
export function MetaSetupAdmin() {
  const t = useTranslations('Admin.metaSetup');
  const locale = useLocale();
  const [data, setData] = useState<SetupData | null>(null);
  const [showToken, setShowToken] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/meta-setup', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setData(d as SetupData | null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) {
    return (
      <Card>
        <CardContent className="p-6">
          <Loader2 className="text-muted-foreground size-5 animate-spin" />
        </CardContent>
      </Card>
    );
  }

  const app = (path: string) =>
    data.appId
      ? `https://developers.facebook.com/apps/${data.appId}/${path}`
      : 'https://developers.facebook.com/apps/';
  const when = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString(locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : null;

  const copy = (value: string) =>
    void navigator.clipboard.writeText(value).then(
      () => toast.success(t('copied')),
      () => toast.error(t('copyFailed'))
    );

  const Value = ({
    label,
    value,
    secret,
  }: {
    label: string;
    value: string | null;
    secret?: boolean;
  }) => (
    <div className="grid gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      <div className="flex items-center gap-1.5">
        <code className="bg-muted text-foreground min-w-0 flex-1 truncate rounded px-2 py-1 text-xs">
          {value === null
            ? t('notSet')
            : secret && !showToken
              ? '•'.repeat(24)
              : value}
        </code>
        {secret && value && (
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label={t('reveal')}
            onClick={() => setShowToken((s) => !s)}
          >
            {showToken ? (
              <EyeOff className="size-3.5" />
            ) : (
              <Eye className="size-3.5" />
            )}
          </Button>
        )}
        {value && (
          <Button
            size="icon"
            variant="ghost"
            className="size-7"
            aria-label={t('copy')}
            onClick={() => copy(value)}
          >
            <Copy className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  );

  const steps: {
    key: StepKey;
    done: boolean;
    optional?: boolean;
    link?: string;
    values?: { label: string; value: string | null; secret?: boolean }[];
  }[] = [
    {
      key: 'createApp',
      done: data.checks.appId,
      link: 'https://developers.facebook.com/apps/creation/',
    },
    {
      key: 'appSecret',
      done: data.checks.appSecret && data.checks.verifyToken,
      link: app('settings/basic/'),
    },
    {
      key: 'basicSettings',
      done: data.checks.siteUrl,
      link: app('settings/basic/'),
      values: [
        { label: t('fields.appDomain'), value: data.values.appDomain },
        { label: t('fields.privacyUrl'), value: data.values.privacyUrl },
        { label: t('fields.termsUrl'), value: data.values.termsUrl },
        {
          label: t('fields.dataDeletionUrl'),
          value: data.values.dataDeletionUrl,
        },
      ],
    },
    {
      key: 'whatsappWebhook',
      done: data.activity.lastWhatsAppInbound !== null,
      link: app('use_cases/'),
      values: [
        { label: t('fields.callbackUrl'), value: data.values.whatsappWebhook },
        {
          label: t('fields.verifyToken'),
          value: data.values.verifyToken,
          secret: true,
        },
      ],
    },
    {
      key: 'testNumber',
      done: data.activity.whatsappAccounts > 0,
      link: app('use_cases/'),
    },
    {
      key: 'socialWebhook',
      optional: true,
      done: data.activity.lastSocialInbound !== null,
      link: app('use_cases/'),
      values: [
        { label: t('fields.callbackUrl'), value: data.values.metaWebhook },
        {
          label: t('fields.verifyToken'),
          value: data.values.verifyToken,
          secret: true,
        },
      ],
    },
    {
      key: 'techProvider',
      optional: true,
      done: data.checks.embeddedSignup,
      link: 'https://business.facebook.com/settings/security',
    },
  ];

  const required = steps.filter((s) => !s.optional);
  const doneCount = required.filter((s) => s.done).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-foreground flex items-center gap-2">
          <PlugZap className="text-primary size-4" /> {t('title')}
        </CardTitle>
        <CardDescription className="text-muted-foreground">
          {t('description', { done: doneCount, total: required.length })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="text-muted-foreground grid gap-1 text-xs sm:grid-cols-2">
          <p>
            {t('lastWhatsApp')}:{' '}
            <span className="text-foreground">
              {when(data.activity.lastWhatsAppInbound) ?? t('never')}
            </span>
          </p>
          <p>
            {t('lastSocial')}:{' '}
            <span className="text-foreground">
              {when(data.activity.lastSocialInbound) ?? t('never')}
            </span>
          </p>
        </div>

        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li
              key={s.key}
              className={cn(
                'border-border rounded-lg border p-4',
                s.done && 'bg-muted/30'
              )}
            >
              <div className="flex items-start gap-3">
                {s.done ? (
                  <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" />
                ) : (
                  <Circle className="text-muted-foreground mt-0.5 size-5 shrink-0" />
                )}
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-foreground text-sm font-semibold">
                    {i + 1}. {t(`steps.${s.key}.title`)}{' '}
                    {s.optional && (
                      <span className="text-muted-foreground text-xs font-normal">
                        ({t('optional')})
                      </span>
                    )}
                  </p>
                  <p className="text-muted-foreground text-sm whitespace-pre-line">
                    {t(`steps.${s.key}.body`)}
                  </p>
                  {s.values && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {s.values.map((v) => (
                        <Value key={v.label} {...v} />
                      ))}
                    </div>
                  )}
                  {s.link && (
                    <a
                      href={s.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
                    >
                      {t(`steps.${s.key}.link`)}{' '}
                      <ExternalLink className="size-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
