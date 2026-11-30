// ============================================================
// Billing — pure plan / subscription helpers (no I/O).
//
// Mirrors the SQL in supabase/migrations/061_saas_billing.sql. The
// database is the source of truth for enforcement (limit triggers,
// account_effective_plan_id); these helpers exist so the UI and API
// routes can explain the same rules without a round trip.
// ============================================================

export const FREE_PLAN_ID = 'free';

export type SubscriptionStatus =
  'trialing' | 'active' | 'past_due' | 'canceled' | 'suspended';

export const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  'trialing',
  'active',
  'past_due',
  'canceled',
  'suspended',
] as const;

export function isSubscriptionStatus(v: unknown): v is SubscriptionStatus {
  return (
    typeof v === 'string' &&
    (SUBSCRIPTION_STATUSES as readonly string[]).includes(v)
  );
}

export interface Plan {
  id: string;
  name: string;
  description: string;
  price_monthly_idr: number;
  /** NULL = unlimited. */
  max_members: number | null;
  max_contacts: number | null;
  max_broadcasts_per_month: number | null;
  ai_enabled: boolean;
  api_enabled: boolean;
  is_public: boolean;
  sort_order: number;
}

export interface Subscription {
  account_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  trial_ends_at: string | null;
  current_period_end: string | null;
  note: string | null;
}

export const PLAN_COLUMNS =
  'id, name, description, price_monthly_idr, max_members, max_contacts, max_broadcasts_per_month, ai_enabled, api_enabled, is_public, sort_order';

export const SUBSCRIPTION_COLUMNS =
  'account_id, plan_id, status, trial_ends_at, current_period_end, note';

/**
 * The plan whose limits apply at `now`. Same rule as the SQL
 * `account_effective_plan_id`: a running trial or an unexpired active
 * period keeps the subscribed plan; everything else falls to free.
 */
export function effectivePlanId(
  sub: Pick<
    Subscription,
    'plan_id' | 'status' | 'trial_ends_at' | 'current_period_end'
  > | null,
  now: Date = new Date()
): string {
  if (!sub) return FREE_PLAN_ID;
  const t = now.getTime();
  if (sub.status === 'trialing') {
    if (!sub.trial_ends_at || Date.parse(sub.trial_ends_at) > t)
      return sub.plan_id;
  }
  if (sub.status === 'active') {
    if (!sub.current_period_end || Date.parse(sub.current_period_end) > t)
      return sub.plan_id;
  }
  return FREE_PLAN_ID;
}

/** Billing periods offered at checkout, in months. */
export const BILLING_PERIODS = [1, 3, 6, 12] as const;
export type BillingPeriod = (typeof BILLING_PERIODS)[number];

export function isBillingPeriod(v: unknown): v is BillingPeriod {
  return (
    typeof v === 'number' && (BILLING_PERIODS as readonly number[]).includes(v)
  );
}

/**
 * Months actually charged for a period. Yearly billing gets two months
 * free (pay 10, get 12) — the common Indonesian SaaS convention.
 */
export function chargedMonths(months: BillingPeriod): number {
  return months === 12 ? 10 : months;
}

/** Total price in Rupiah for `months` of `plan`. */
export function checkoutAmount(
  plan: Pick<Plan, 'price_monthly_idr'>,
  months: BillingPeriod
): number {
  return plan.price_monthly_idr * chargedMonths(months);
}

/** "Rp149.000" — whole Rupiah, Indonesian grouping. */
export function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(amount);
}

/** Days left until `iso` (ceil, never negative). NULL when no date. */
export function daysUntil(
  iso: string | null,
  now: Date = new Date()
): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - now.getTime();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

export interface Usage {
  members: number;
  contacts: number;
  broadcastsThisMonth: number;
}

export type LimitKind = 'members' | 'contacts' | 'broadcasts';

/** Is `used` at/over `limit`? (NULL limit = unlimited.) */
export function atLimit(used: number, limit: number | null): boolean {
  return limit !== null && used >= limit;
}
