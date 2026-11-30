// ============================================================
// Billing reminder emails — run by GET /api/billing/cron.
//
//   "ending"  — trial / paid period ends within REMIND_DAYS
//   "expired" — it ended within the last EXPIRED_LOOKBACK_DAYS
//
// Each fires once per cycle: the end date it was sent for is stored on
// account_subscriptions (migration 062) and claimed BEFORE sending, so
// overlapping cron runs can't double-send (at-most-once delivery).
// Recipients: the account's owner and admins.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import { appName } from '@/lib/brand';
import { renderEmailLayout, sendEmail } from '@/lib/email/send';
import { daysUntil, type SubscriptionStatus } from './plans';

export const REMIND_DAYS = 3;
export const EXPIRED_LOOKBACK_DAYS = 7;
const DAY = 86_400_000;

export interface ReminderSub {
  account_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  trial_ends_at: string | null;
  current_period_end: string | null;
  reminder_sent_for: string | null;
  expired_sent_for: string | null;
}

export type ReminderKind = 'ending' | 'expired';

/** The end date that matters for this subscription, if any. */
export function cycleEnd(
  sub: Pick<ReminderSub, 'status' | 'trial_ends_at' | 'current_period_end'>
): string | null {
  if (sub.status === 'trialing') return sub.trial_ends_at;
  if (sub.status === 'active') return sub.current_period_end;
  return null;
}

function sameInstant(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && Date.parse(a) === Date.parse(b);
}

/** Pure decision: which email (if any) is due for this subscription now. */
export function classifyReminder(
  sub: ReminderSub,
  now: Date = new Date()
): ReminderKind | null {
  const end = cycleEnd(sub);
  if (!end) return null;
  const endMs = Date.parse(end);
  if (Number.isNaN(endMs)) return null;
  const t = now.getTime();
  if (endMs > t && endMs <= t + REMIND_DAYS * DAY) {
    return sameInstant(sub.reminder_sent_for, end) ? null : 'ending';
  }
  if (endMs <= t && endMs > t - EXPIRED_LOOKBACK_DAYS * DAY) {
    return sameInstant(sub.expired_sent_for, end) ? null : 'expired';
  }
  return null;
}

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
}

export function buildReminderEmail(opts: {
  kind: ReminderKind;
  trial: boolean;
  planName: string;
  accountName: string;
  endsAt: string;
  now?: Date;
}): { subject: string; html: string; text: string } {
  const t = getT('Billing.emails');
  const brand = appName();
  const locale = process.env.NEXT_PUBLIC_APP_LOCALE || 'en';
  const date = new Date(opts.endsAt).toLocaleDateString(locale, {
    dateStyle: 'long',
    timeZone: 'Asia/Jakarta',
  });
  const days = daysUntil(opts.endsAt, opts.now) ?? 0;
  const vars = {
    plan: opts.planName,
    account: opts.accountName,
    date,
    days,
    brand,
  };
  const key = `${opts.kind}${opts.trial ? 'Trial' : 'Paid'}`;
  const subject = t(`${key}.subject`, vars);
  const base = siteUrl();
  const { html, text } = renderEmailLayout({
    brand,
    heading: t(`${key}.heading`, vars),
    paragraphs: [t(`${key}.body`, vars), t(`${opts.kind}Note`, vars)],
    button: base
      ? { label: t('cta'), url: `${base}/settings?tab=billing` }
      : undefined,
    footer: t('footer', vars),
  });
  return { subject, html, text };
}

export interface ReminderRunResult {
  checked: number;
  sent: number;
  skipped: number;
}

/** Find due reminders, claim them, send them. Never throws per-row. */
export async function runBillingReminders(
  now: Date = new Date(),
  db: SupabaseClient = supabaseAdmin()
): Promise<ReminderRunResult> {
  const lo = new Date(
    now.getTime() - EXPIRED_LOOKBACK_DAYS * DAY
  ).toISOString();
  const hi = new Date(now.getTime() + REMIND_DAYS * DAY).toISOString();
  const cols =
    'account_id, plan_id, status, trial_ends_at, current_period_end, reminder_sent_for, expired_sent_for';

  const [trials, paid, plansRes] = await Promise.all([
    db
      .from('account_subscriptions')
      .select(cols)
      .eq('status', 'trialing')
      .gte('trial_ends_at', lo)
      .lte('trial_ends_at', hi),
    db
      .from('account_subscriptions')
      .select(cols)
      .eq('status', 'active')
      .gte('current_period_end', lo)
      .lte('current_period_end', hi),
    db.from('plans').select('id, name, price_monthly_idr'),
  ]);
  const subs = [
    ...((trials.data ?? []) as ReminderSub[]),
    ...((paid.data ?? []) as ReminderSub[]),
  ];
  const plans = new Map(
    (
      (plansRes.data ?? []) as {
        id: string;
        name: string;
        price_monthly_idr: number;
      }[]
    ).map((p) => [p.id, p])
  );

  const result: ReminderRunResult = {
    checked: subs.length,
    sent: 0,
    skipped: 0,
  };

  for (const sub of subs) {
    const kind = classifyReminder(sub, now);
    const plan = plans.get(sub.plan_id);
    // Free plans with an end date have nothing to renew.
    if (
      !kind ||
      !plan ||
      (sub.status === 'active' && plan.price_monthly_idr <= 0)
    ) {
      result.skipped++;
      continue;
    }
    const end = cycleEnd(sub)!;
    const column = kind === 'ending' ? 'reminder_sent_for' : 'expired_sent_for';

    // Claim: only succeeds if nobody stored this end date yet.
    const { data: claimed } = await db
      .from('account_subscriptions')
      .update({ [column]: end })
      .eq('account_id', sub.account_id)
      .or(`${column}.is.null,${column}.neq."${end}"`)
      .select('account_id');
    if (!claimed || claimed.length === 0) {
      result.skipped++;
      continue;
    }

    const [{ data: account }, { data: admins }] = await Promise.all([
      db.from('accounts').select('name').eq('id', sub.account_id).maybeSingle(),
      db
        .from('profiles')
        .select('email')
        .eq('account_id', sub.account_id)
        .in('account_role', ['owner', 'admin']),
    ]);
    const to = ((admins ?? []) as { email: string | null }[])
      .map((r) => r.email ?? '')
      .filter(Boolean);

    const email = buildReminderEmail({
      kind,
      trial: sub.status === 'trialing',
      planName: plan.name,
      accountName: (account as { name?: string } | null)?.name ?? '',
      endsAt: end,
      now,
    });
    const res = await sendEmail({ to, ...email });
    if (res.sent) result.sent++;
    else {
      result.skipped++;
      if (res.reason === 'provider_error') {
        console.error(
          '[billing reminders] send failed',
          sub.account_id,
          res.detail
        );
      }
    }
  }
  return result;
}

/** Housekeeping: checkout attempts abandoned for > 48h become 'expired'. */
export async function expireStalePendingInvoices(
  now: Date = new Date(),
  db: SupabaseClient = supabaseAdmin()
): Promise<number> {
  const cutoff = new Date(now.getTime() - 2 * DAY).toISOString();
  const { data } = await db
    .from('billing_invoices')
    .update({ status: 'expired' })
    .eq('status', 'pending')
    .lt('created_at', cutoff)
    .select('id');
  return data?.length ?? 0;
}
