import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { splitMinutes } from '@/lib/reports/sla';

/** Returns a formatter: minutes → "1d 2h" / "3h 5m" / "4m 10s" / "—". */
export function useDurationFormatter() {
  const t = useTranslations('Reports.duration');
  return useCallback(
    (minutes: number | null | undefined) => {
      const parts = splitMinutes(minutes);
      if (!parts) return '—';
      if (parts.days > 0) return t('dh', { days: parts.days, hours: parts.hours });
      if (parts.hours > 0) return t('hm', { hours: parts.hours, minutes: parts.minutes });
      return t('ms', { minutes: parts.minutes, seconds: parts.seconds });
    },
    [t],
  );
}
