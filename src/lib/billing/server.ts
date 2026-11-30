// ============================================================
// Billing — server-side reads + entitlement guards.
//
// Server-only (service-role client). Every query is filtered by an
// explicit account id; never pass a client-supplied id here without
// first resolving it from the caller's session / API key.
// ============================================================

import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import {
  effectivePlanId,
  FREE_PLAN_ID,
  PLAN_COLUMNS,
  SUBSCRIPTION_COLUMNS,
  type Plan,
  type Subscription,
  type Usage,
} from './plans';
import type { PlanLimitResponseBody } from './limits';

const t = getT('Billing.errors');

export interface Entitlements {
  subscription: Subscription | null;
  /** Plan the account subscribed to (may differ from the effective one). */
  subscribedPlan: Plan | null;
  /** Plan whose limits apply right now. */
  plan: Plan;
  suspended: boolean;
}

/** Built-in fallback so a missing `plans` row can never lift every limit. */
const FALLBACK_FREE: Plan = {
  id: FREE_PLAN_ID,
  name: 'Free',
  description: '',
  price_monthly_idr: 0,
  max_members: 1,
  max_contacts: 500,
  max_broadcasts_per_month: 2,
  ai_enabled: false,
  api_enabled: false,
  is_public: true,
  sort_order: 0,
};

export async function listPlans(
  db: SupabaseClient = supabaseAdmin(),
  { publicOnly = false }: { publicOnly?: boolean } = {}
): Promise<Plan[]> {
  let q = db
    .from('plans')
    .select(PLAN_COLUMNS)
    .order('sort_order', { ascending: true });
  if (publicOnly) q = q.eq('is_public', true);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Plan[];
}

export async function getEntitlements(
  accountId: string,
  db: SupabaseClient = supabaseAdmin()
): Promise<Entitlements> {
  const [{ data: sub, error: subErr }, plans] = await Promise.all([
    db
      .from('account_subscriptions')
      .select(SUBSCRIPTION_COLUMNS)
      .eq('account_id', accountId)
      .maybeSingle(),
    listPlans(db),
  ]);
  if (subErr) throw subErr;

  const subscription = (sub ?? null) as Subscription | null;
  const effId = effectivePlanId(subscription);
  const byId = new Map(plans.map((p) => [p.id, p]));
  const plan = byId.get(effId) ?? byId.get(FREE_PLAN_ID) ?? FALLBACK_FREE;

  return {
    subscription,
    subscribedPlan: subscription
      ? (byId.get(subscription.plan_id) ?? null)
      : null,
    plan,
    suspended: subscription?.status === 'suspended',
  };
}

export async function getUsage(
  accountId: string,
  db: SupabaseClient = supabaseAdmin(),
  now: Date = new Date()
): Promise<Usage> {
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  ).toISOString();
  const [members, contacts, broadcasts] = await Promise.all([
    db
      .from('profiles')
      .select('user_id', { count: 'exact', head: true })
      .eq('account_id', accountId),
    db
      .from('contacts')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId),
    db
      .from('broadcasts')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
      .gte('created_at', monthStart),
  ]);
  return {
    members: members.count ?? 0,
    contacts: contacts.count ?? 0,
    broadcastsThisMonth: broadcasts.count ?? 0,
  };
}

// ------------------------------------------------------------
// Guards — return a ready 402/403 response, or null when allowed.
// ------------------------------------------------------------

function blocked(
  kind: PlanLimitResponseBody['kind'],
  message: string,
  status = 402
) {
  const body: PlanLimitResponseBody = {
    error: message,
    code: 'plan_limit',
    kind,
  };
  return NextResponse.json(body, { status });
}

/** Block every outbound action of a suspended account. */
export async function suspendedGuard(
  accountId: string
): Promise<NextResponse | null> {
  const ent = await getEntitlements(accountId);
  return ent.suspended ? blocked('suspended', t('suspended'), 403) : null;
}

export async function aiGuard(accountId: string): Promise<NextResponse | null> {
  const ent = await getEntitlements(accountId);
  if (ent.suspended) return blocked('suspended', t('suspended'), 403);
  return ent.plan.ai_enabled ? null : blocked('ai', t('aiNotInPlan'));
}

/** Boolean variant for background paths (webhook → AI auto-reply). */
export async function aiAllowed(accountId: string): Promise<boolean> {
  try {
    const ent = await getEntitlements(accountId);
    return !ent.suspended && ent.plan.ai_enabled;
  } catch {
    // Fail closed: an unknown plan state must not spend tokens.
    return false;
  }
}

/**
 * Background paths (webhook bots, cron). Fails OPEN: a transient read
 * error must not silence every tenant's bots — suspension is a manual,
 * rare state, unlike the paid-feature checks above which fail closed.
 */
export async function isAccountSuspended(accountId: string): Promise<boolean> {
  try {
    const { data } = await supabaseAdmin()
      .from('account_subscriptions')
      .select('status')
      .eq('account_id', accountId)
      .maybeSingle();
    return data?.status === 'suspended';
  } catch {
    return false;
  }
}

export async function apiAccessAllowed(accountId: string): Promise<boolean> {
  const ent = await getEntitlements(accountId);
  return !ent.suspended && ent.plan.api_enabled;
}

/**
 * Invites: members + still-pending invitations must stay under the
 * plan's seat limit, so an admin can't mint ten links on a 3-seat plan.
 */
export async function memberSeatGuard(
  accountId: string
): Promise<NextResponse | null> {
  const db = supabaseAdmin();
  const ent = await getEntitlements(accountId, db);
  if (ent.suspended) return blocked('suspended', t('suspended'), 403);
  const limit = ent.plan.max_members;
  if (limit === null) return null;
  const [{ count: members }, { count: pending }] = await Promise.all([
    db
      .from('profiles')
      .select('user_id', { count: 'exact', head: true })
      .eq('account_id', accountId),
    db
      .from('account_invitations')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
      .is('accepted_at', null)
      .gt('expires_at', new Date().toISOString()),
  ]);
  const used = (members ?? 0) + (pending ?? 0);
  return used >= limit
    ? blocked('members', t('membersLimit', { limit }))
    : null;
}

// ------------------------------------------------------------
// Platform admin (the SaaS operator — not a tenant role).
// ------------------------------------------------------------

/** Emails listed in PLATFORM_ADMIN_EMAILS (comma separated, case-insensitive). */
export function isPlatformAdminEmail(
  email: string | null | undefined
): boolean {
  if (!email) return false;
  const list = (process.env.PLATFORM_ADMIN_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}
