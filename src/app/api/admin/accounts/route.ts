// ============================================================
// /api/admin/accounts — platform operator view of every tenant.
//
//   GET ?q=&page= — accounts with owner email, subscription, usage,
//                   plus platform-wide stats. Platform admin only.
// ============================================================

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/billing/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  effectivePlanId,
  SUBSCRIPTION_COLUMNS,
  type Subscription,
} from '@/lib/billing/plans';
import { listPlans } from '@/lib/billing/server';

const PAGE_SIZE = 50;

export async function GET(request: Request) {
  try {
    await requirePlatformAdmin();
    const db = supabaseAdmin();
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
    const page = Math.max(
      0,
      Number.parseInt(url.searchParams.get('page') ?? '0', 10) || 0
    );

    let query = db
      .from('accounts')
      .select('id, name, owner_user_id, created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (q)
      query = query.ilike('name', `%${q.replace(/[%_]/g, (c) => `\\${c}`)}%`);
    const { data: accounts, count, error } = await query;
    if (error) throw error;

    const ids = (accounts ?? []).map((a) => a.id);
    const [subsRes, profilesRes, plans] = await Promise.all([
      ids.length
        ? db
            .from('account_subscriptions')
            .select(SUBSCRIPTION_COLUMNS)
            .in('account_id', ids)
        : Promise.resolve({ data: [] as Subscription[] }),
      ids.length
        ? db
            .from('profiles')
            .select('account_id, user_id, email')
            .in('account_id', ids)
        : Promise.resolve({
            data: [] as {
              account_id: string;
              user_id: string;
              email: string;
            }[],
          }),
      listPlans(db),
    ]);
    const subs = new Map(
      ((subsRes.data ?? []) as Subscription[]).map((s) => [s.account_id, s])
    );
    const profiles = (profilesRes.data ?? []) as {
      account_id: string;
      user_id: string;
      email: string;
    }[];

    const contactCounts = await Promise.all(
      ids.map((id) =>
        db
          .from('contacts')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', id)
          .then(({ count: c }) => [id, c ?? 0] as const)
      )
    );
    const contacts = new Map(contactCounts);

    const rows = (accounts ?? []).map((a) => {
      const sub = subs.get(a.id) ?? null;
      const members = profiles.filter((p) => p.account_id === a.id);
      return {
        id: a.id,
        name: a.name,
        created_at: a.created_at,
        owner_email:
          members.find((p) => p.user_id === a.owner_user_id)?.email ?? null,
        members: members.length,
        contacts: contacts.get(a.id) ?? 0,
        subscription: sub,
        effective_plan_id: effectivePlanId(sub),
      };
    });

    // Platform stats (whole table, not just this page).
    const { data: allSubs } = await db
      .from('account_subscriptions')
      .select(SUBSCRIPTION_COLUMNS);
    const priceById = new Map(plans.map((p) => [p.id, p.price_monthly_idr]));
    let paying = 0;
    let trialing = 0;
    let suspended = 0;
    let mrr = 0;
    for (const s of (allSubs ?? []) as Subscription[]) {
      const eff = effectivePlanId(s);
      if (s.status === 'suspended') suspended++;
      else if (s.status === 'trialing' && eff !== 'free') trialing++;
      else if (s.status === 'active' && (priceById.get(eff) ?? 0) > 0) {
        paying++;
        mrr += priceById.get(eff) ?? 0;
      }
    }
    const monthStart = new Date(
      Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)
    ).toISOString();
    const { data: paidThisMonth } = await db
      .from('billing_invoices')
      .select('amount_idr')
      .eq('status', 'paid')
      .gte('paid_at', monthStart);
    const revenueThisMonth = (paidThisMonth ?? []).reduce(
      (sum, r) => sum + Number(r.amount_idr),
      0
    );

    return NextResponse.json({
      accounts: rows,
      total: count ?? rows.length,
      page,
      pageSize: PAGE_SIZE,
      plans,
      stats: {
        accounts: allSubs?.length ?? 0,
        paying,
        trialing,
        suspended,
        mrr,
        revenueThisMonth,
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
