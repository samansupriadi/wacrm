// ============================================================
// /api/billing/checkout
//
//   POST { planId, months } — start a Midtrans Snap payment for the
//        caller's account. Admin+. Returns { redirectUrl }.
//
// The amount is computed server-side from the `plans` row; the client
// only chooses which plan and how many months.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { getT } from '@/lib/i18n/translate';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  checkoutAmount,
  isBillingPeriod,
  PLAN_COLUMNS,
  type Plan,
} from '@/lib/billing/plans';
import {
  createSnapTransaction,
  midtransConfig,
  newOrderId,
} from '@/lib/billing/midtrans';
import { appName } from '@/lib/brand';

const t = getT('Billing.errors');

function baseUrl(request: Request): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  return new URL(request.url).origin;
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');

    const limit = checkRateLimit(
      `billing:checkout:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const cfg = midtransConfig();
    if (!cfg) {
      return NextResponse.json(
        { error: t('paymentsDisabled') },
        { status: 503 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      planId?: unknown;
      months?: unknown;
    } | null;
    const planId = typeof body?.planId === 'string' ? body.planId : '';
    const months = body?.months;
    if (!isBillingPeriod(months)) {
      return NextResponse.json({ error: t('invalidPeriod') }, { status: 400 });
    }

    const db = supabaseAdmin();
    const { data: planRow } = await db
      .from('plans')
      .select(PLAN_COLUMNS)
      .eq('id', planId)
      .eq('is_public', true)
      .maybeSingle();
    const plan = planRow as Plan | null;
    if (!plan || plan.price_monthly_idr <= 0) {
      return NextResponse.json({ error: t('invalidPlan') }, { status: 400 });
    }

    const { data: sub } = await db
      .from('account_subscriptions')
      .select('status')
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (sub?.status === 'suspended') {
      return NextResponse.json({ error: t('suspended') }, { status: 403 });
    }

    const amount = checkoutAmount(plan, months);
    const orderId = newOrderId(ctx.accountId);

    const { data: invoice, error: insErr } = await db
      .from('billing_invoices')
      .insert({
        account_id: ctx.accountId,
        plan_id: plan.id,
        months,
        amount_idr: amount,
        order_id: orderId,
        created_by_user_id: ctx.userId,
      })
      .select('id')
      .single();
    if (insErr || !invoice) throw insErr ?? new Error('invoice insert failed');

    const {
      data: { user },
    } = await ctx.supabase.auth.getUser();

    try {
      const snap = await createSnapTransaction(cfg, {
        orderId,
        amount,
        itemId: `${plan.id}-${months}m`,
        itemName: `${appName()} ${plan.name} ${months} bln`,
        customerEmail: user?.email ?? null,
        customerName: ctx.account.name,
        finishUrl: `${baseUrl(request)}/settings?tab=billing&order=${encodeURIComponent(orderId)}`,
      });
      await db
        .from('billing_invoices')
        .update({ redirect_url: snap.redirect_url })
        .eq('id', invoice.id);
      return NextResponse.json({ redirectUrl: snap.redirect_url, orderId });
    } catch (err) {
      console.error('[POST /api/billing/checkout] Midtrans error:', err);
      await db
        .from('billing_invoices')
        .update({ status: 'failed' })
        .eq('id', invoice.id);
      return NextResponse.json({ error: t('gatewayError') }, { status: 502 });
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
