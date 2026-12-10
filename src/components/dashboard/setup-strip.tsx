'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import { setupSteps, type OverviewSetup } from '@/lib/dashboard/overview'

/**
 * One-line setup reminder shown above the dashboard while a step is
 * still open (most often: WhatsApp not connected). Replaces the full-page
 * hero, which hid every number on the dashboard until setup was done.
 */
export function SetupStrip({ setup, canEdit }: { setup: OverviewSetup; canEdit: boolean }) {
  const t = useTranslations('Dashboard.overview.setup')
  const steps = setupSteps(setup)
  const done = steps.filter((s) => s.done).length
  const next = steps.find((s) => !s.done)
  if (!next) return null

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 sm:flex-row sm:items-center">
      <div
        className="relative size-9 shrink-0 rounded-full"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={done}
        aria-label={t('progress', { done, total: steps.length })}
        style={{
          background: `conic-gradient(var(--primary) ${(done / steps.length) * 360}deg, var(--muted) 0)`,
        }}
      >
        <span className="absolute inset-[3px] flex items-center justify-center rounded-full bg-card text-[11px] font-medium tabular-nums text-foreground">
          {done}/{steps.length}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{t(`steps.${next.id}.title`)}</p>
        <p className="text-sm text-muted-foreground">{t(`steps.${next.id}.description`)}</p>
      </div>
      {canEdit || next.id !== 'whatsapp' ? (
        <Link href={next.href} className={buttonVariants({ size: 'sm' })}>
          {t(`steps.${next.id}.action`)}
        </Link>
      ) : null}
    </div>
  )
}
