'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  ArrowRight,
  Headset,
  MessageCircle,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * First-run hero on the dashboard while no WhatsApp number is
 * connected: what you get, the three connection steps, one big button.
 * The setup checklist renders below it for the remaining steps.
 */
export function ConnectWhatsAppHero({ canConnect }: { canConnect: boolean }) {
  const t = useTranslations('Dashboard.connectHero');

  const perks = [
    { icon: ShieldCheck, key: 'official' },
    { icon: Sparkles, key: 'features' },
    { icon: Headset, key: 'support' },
  ] as const;

  return (
    <section className="border-border bg-card relative overflow-hidden rounded-xl border px-6 py-10 text-center">
      <div
        aria-hidden
        className="bg-primary/10 pointer-events-none absolute -top-24 -right-24 size-64 rounded-full blur-3xl"
      />
      <div className="bg-primary text-primary-foreground mx-auto flex size-14 items-center justify-center rounded-2xl shadow-sm">
        <MessageCircle className="size-7" />
      </div>
      <h2 className="text-foreground mt-5 text-2xl font-bold tracking-tight">
        {t('title')}
      </h2>
      <p className="text-muted-foreground mx-auto mt-2 max-w-xl text-sm">
        {t('subtitle')}
      </p>

      <div className="mx-auto mt-8 grid max-w-3xl gap-3 sm:grid-cols-3">
        {perks.map(({ icon: Icon, key }) => (
          <div
            key={key}
            className="border-border bg-background rounded-lg border p-4 text-left"
          >
            <Icon className="text-primary size-5" />
            <p className="text-foreground mt-2 text-sm font-semibold">
              {t(`perks.${key}.title`)}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
              {t(`perks.${key}.desc`)}
            </p>
          </div>
        ))}
      </div>

      <div className="border-border mx-auto mt-6 max-w-3xl rounded-lg border border-dashed p-4">
        <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
          {t('stepsTitle')}
        </p>
        <ol className="mt-3 grid gap-3 text-left sm:grid-cols-3">
          {(['one', 'two', 'three'] as const).map((k, i) => (
            <li key={k} className="flex items-start gap-2 text-sm">
              <span className="bg-primary text-primary-foreground flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                {i + 1}
              </span>
              <span className="text-foreground">{t(`steps.${k}`)}</span>
            </li>
          ))}
        </ol>
      </div>

      {canConnect ? (
        <Link
          href="/settings?tab=whatsapp"
          className={cn(buttonVariants({ size: 'lg' }), 'mt-8 gap-2 px-6')}
        >
          {t('button')}
          <ArrowRight className="size-4" />
        </Link>
      ) : (
        <p className="text-muted-foreground mt-8 text-sm">{t('askAdmin')}</p>
      )}
      <p className="text-muted-foreground mt-3 text-xs">{t('duration')}</p>
    </section>
  );
}
