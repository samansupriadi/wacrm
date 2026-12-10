import type { Broadcast } from '@/types';

export type TemplateCategory = 'Marketing' | 'Utility' | 'Authentication';

/** Per delivered message, in `currency` (migration 071 columns). */
export interface RateCard {
  currency: string;
  Marketing: number;
  Utility: number;
  Authentication: number;
}

export const DEFAULT_RATE_CARD: RateCard = {
  currency: 'IDR',
  Marketing: 586.33,
  Utility: 356.65,
  Authentication: 356.65,
};

export type CampaignBroadcast = Pick<
  Broadcast,
  | 'id'
  | 'name'
  | 'template_name'
  | 'template_language'
  | 'status'
  | 'total_recipients'
  | 'sent_count'
  | 'delivered_count'
  | 'read_count'
  | 'replied_count'
  | 'failed_count'
  | 'created_at'
>;

export interface TemplateRef {
  name: string;
  language?: string | null;
  category?: string | null;
}

export interface Funnel {
  recipients: number;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  failed: number;
}

export interface CampaignRow extends Funnel {
  id: string;
  name: string;
  template: string;
  /** null when the template is no longer in the account's list. */
  category: TemplateCategory | null;
  rate: number;
  cost: number;
  createdAt: string;
}

export interface CampaignCostSummary {
  totals: Funnel & { cost: number; campaigns: number };
  byCategory: Record<TemplateCategory | 'unknown', { delivered: number; cost: number }>;
  rows: CampaignRow[];
}

const CATEGORIES: readonly TemplateCategory[] = ['Marketing', 'Utility', 'Authentication'];

export function toCategory(raw: string | null | undefined): TemplateCategory | null {
  const match = CATEGORIES.find((c) => c.toLowerCase() === (raw ?? '').trim().toLowerCase());
  return match ?? null;
}

function templateKey(name: string, language?: string | null) {
  return `${name}\u0000${language ?? ''}`;
}

/**
 * Looks a broadcast's template up by name + language, falling back to
 * name only (the same template name can exist in several languages with
 * one category).
 */
export function buildCategoryLookup(templates: readonly TemplateRef[]) {
  const exact = new Map<string, TemplateCategory>();
  const byName = new Map<string, TemplateCategory>();
  for (const t of templates) {
    const category = toCategory(t.category);
    if (!category) continue;
    exact.set(templateKey(t.name, t.language), category);
    if (!byName.has(t.name)) byName.set(t.name, category);
  }
  return (name: string, language?: string | null): TemplateCategory | null =>
    exact.get(templateKey(name, language)) ?? byName.get(name) ?? null;
}

/**
 * Meta bills a template message once it is delivered, by category.
 * Unknown categories are priced at the Marketing rate (the highest), so
 * the estimate errs high rather than low.
 */
export function summarizeCampaignCosts(
  broadcasts: readonly CampaignBroadcast[],
  templates: readonly TemplateRef[],
  rates: RateCard,
): CampaignCostSummary {
  const lookup = buildCategoryLookup(templates);
  const byCategory: CampaignCostSummary['byCategory'] = {
    Marketing: { delivered: 0, cost: 0 },
    Utility: { delivered: 0, cost: 0 },
    Authentication: { delivered: 0, cost: 0 },
    unknown: { delivered: 0, cost: 0 },
  };
  const totals = {
    recipients: 0, sent: 0, delivered: 0, read: 0, replied: 0, failed: 0, cost: 0, campaigns: 0,
  };

  const rows = broadcasts
    .filter((b) => b.status !== 'draft')
    .map((b): CampaignRow => {
      const category = lookup(b.template_name, b.template_language);
      const rate = rates[category ?? 'Marketing'];
      const delivered = b.delivered_count ?? 0;
      const cost = roundMoney(delivered * rate);
      const row: CampaignRow = {
        id: b.id,
        name: b.name,
        template: b.template_name,
        category,
        rate,
        cost,
        createdAt: b.created_at,
        recipients: b.total_recipients ?? 0,
        sent: b.sent_count ?? 0,
        delivered,
        read: b.read_count ?? 0,
        replied: b.replied_count ?? 0,
        failed: b.failed_count ?? 0,
      };
      const bucket = byCategory[category ?? 'unknown'];
      bucket.delivered += delivered;
      bucket.cost = roundMoney(bucket.cost + cost);
      totals.recipients += row.recipients;
      totals.sent += row.sent;
      totals.delivered += row.delivered;
      totals.read += row.read;
      totals.replied += row.replied;
      totals.failed += row.failed;
      totals.cost = roundMoney(totals.cost + cost);
      totals.campaigns += 1;
      return row;
    });

  return { totals, byCategory, rows };
}

/** Share of `part` in `whole` as a 0–100 number with one decimal. */
export function rate(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Parses an admin-entered rate ("356,65" or "356.65"); null if invalid. */
export function parseRate(raw: string): number | null {
  const normalized = raw.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,4})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) && value <= 1_000_000 ? value : null;
}

/** accounts columns holding the rate card (migration 071). */
export const RATE_CARD_COLUMNS =
  'wa_rate_currency, wa_rate_marketing, wa_rate_utility, wa_rate_authentication';

export interface RateCardRow {
  wa_rate_currency: string | null;
  wa_rate_marketing: number | string | null;
  wa_rate_utility: number | string | null;
  wa_rate_authentication: number | string | null;
}

/** NUMERIC comes back from PostgREST as a string; fall back to defaults when missing. */
export function rateCardFromRow(row: RateCardRow | null | undefined): RateCard {
  if (!row) return DEFAULT_RATE_CARD;
  const num = (v: number | string | null, fallback: number) => {
    const n = Number(v);
    return v !== null && Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    currency: row.wa_rate_currency || DEFAULT_RATE_CARD.currency,
    Marketing: num(row.wa_rate_marketing, DEFAULT_RATE_CARD.Marketing),
    Utility: num(row.wa_rate_utility, DEFAULT_RATE_CARD.Utility),
    Authentication: num(row.wa_rate_authentication, DEFAULT_RATE_CARD.Authentication),
  };
}

/**
 * Upper-bound cost of sending a template to `recipients` contacts:
 * assumes every message is delivered (Meta bills on delivery). Unknown
 * categories use the Marketing rate, like the campaign report.
 */
export function estimateBroadcastCost(
  recipients: number,
  category: string | null | undefined,
  rates: RateCard,
): { category: TemplateCategory; rate: number; cost: number } {
  const resolved = toCategory(category) ?? 'Marketing';
  const rate = rates[resolved];
  return { category: resolved, rate, cost: roundMoney(Math.max(0, recipients) * rate) };
}

/**
 * Currency amount in the app's locale (pass next-intl's `useLocale()`;
 * the browser default otherwise). Falls back to "CODE 1234" for an
 * invalid ISO code.
 */
export function formatMoney(value: number, currency: string, fractionDigits = 0, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(fractionDigits)}`;
  }
}
