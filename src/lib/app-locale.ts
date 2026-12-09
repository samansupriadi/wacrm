/**
 * Locale-aware formatting for plain helpers and render code that can't
 * use next-intl's `useFormatter` hook.
 *
 * Bare `toLocaleString()` follows the *browser* language, so an English
 * browser showed "92.3%" and "12/6/2026" inside the Indonesian UI. The
 * root layout sets `<html lang>` to the UI locale; these helpers read it.
 */
export function appLocale(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.documentElement.lang || undefined;
}

export function formatNumber(value: number): string {
  return value.toLocaleString(appLocale());
}

/** `value` is already a percentage (92.3 → "92,3%" in Indonesian). */
export function formatPercent(value: number, maximumFractionDigits = 1): string {
  return (value / 100).toLocaleString(appLocale(), { style: 'percent', maximumFractionDigits });
}

/** "9 Des 2026" */
export function formatDate(value: string | number | Date): string {
  return new Date(value).toLocaleDateString(appLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "9 Des 2026, 14.12" */
export function formatDateTime(value: string | number | Date): string {
  return new Date(value).toLocaleString(appLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
