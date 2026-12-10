'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

export const REPORT_PERIODS = [7, 30, 90] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** Segmented 7 / 30 / 90-day picker shared by the report pages. */
export function PeriodSelect({
  value,
  onChange,
}: {
  value: ReportPeriod;
  onChange: (value: ReportPeriod) => void;
}) {
  const t = useTranslations('Reports');
  return (
    <div role="group" aria-label={t('period')} className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
      {REPORT_PERIODS.map((days) => (
        <button
          key={days}
          type="button"
          onClick={() => onChange(days)}
          aria-pressed={value === days}
          className={cn(
            'rounded-md px-3 py-1 text-xs font-medium transition-colors',
            value === days ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t('lastDays', { days })}
        </button>
      ))}
    </div>
  );
}

/** ISO timestamp for the start of the last `days` days (local midnight). */
export function periodStart(days: number, now = new Date()): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  return start.toISOString();
}

/** A labelled figure for the report KPI rows. */
export function StatTile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'good' | 'warn' | 'bad';
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-1 text-lg font-semibold tabular-nums text-foreground sm:text-2xl',
          tone === 'good' && 'text-emerald-600 dark:text-emerald-400',
          tone === 'warn' && 'text-amber-600 dark:text-amber-400',
          tone === 'bad' && 'text-red-600 dark:text-red-400',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
