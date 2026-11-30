// ============================================================
// /api/admin/accounts/[id]
//
//   PATCH { planId?, status?, trialEndsAt?, currentPeriodEnd?, note? }
//         — change a tenant's subscription by hand (custom deals,
//         manual bank transfer, suspension). Platform admin only.
//         Dates: ISO string, or null to clear.
// ============================================================

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/billing/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  isSubscriptionStatus,
  SUBSCRIPTION_COLUMNS,
} from '@/lib/billing/plans';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseDate(v: unknown): string | null | undefined | 'invalid' {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) return 'invalid';
  return new Date(v).toISOString();
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requirePlatformAdmin();
    const limit = checkRateLimit(
      `platform:account:${admin.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    if (!UUID_RE.test(id))
      return NextResponse.json(
        { error: 'Invalid account id' },
        { status: 400 }
      );

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body)
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 });

    const db = supabaseAdmin();
    const update: Record<string, unknown> = {};

    if (body.planId !== undefined) {
      if (typeof body.planId !== 'string')
        return NextResponse.json({ error: 'Invalid planId' }, { status: 400 });
      const { data: plan } = await db
        .from('plans')
        .select('id')
        .eq('id', body.planId)
        .maybeSingle();
      if (!plan)
        return NextResponse.json({ error: 'Unknown plan' }, { status: 400 });
      update.plan_id = body.planId;
    }
    if (body.status !== undefined) {
      if (!isSubscriptionStatus(body.status))
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      update.status = body.status;
    }
    for (const [key, col] of [
      ['trialEndsAt', 'trial_ends_at'],
      ['currentPeriodEnd', 'current_period_end'],
    ] as const) {
      const d = parseDate(body[key]);
      if (d === 'invalid')
        return NextResponse.json({ error: `Invalid ${key}` }, { status: 400 });
      if (d !== undefined) update[col] = d;
    }
    if (body.note !== undefined) {
      if (body.note !== null && typeof body.note !== 'string') {
        return NextResponse.json({ error: 'Invalid note' }, { status: 400 });
      }
      update.note =
        typeof body.note === 'string' ? body.note.slice(0, 500) || null : null;
    }
    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    }

    const { data: account } = await db
      .from('accounts')
      .select('id')
      .eq('id', id)
      .maybeSingle();
    if (!account)
      return NextResponse.json({ error: 'Account not found' }, { status: 404 });

    // Update only the fields sent; a missing row (pre-061 account that
    // escaped the backfill) is created with free/active defaults.
    const { data: existing } = await db
      .from('account_subscriptions')
      .select('account_id')
      .eq('account_id', id)
      .maybeSingle();
    const { data, error } = existing
      ? await db
          .from('account_subscriptions')
          .update(update)
          .eq('account_id', id)
          .select(SUBSCRIPTION_COLUMNS)
          .single()
      : await db
          .from('account_subscriptions')
          .insert({
            account_id: id,
            plan_id: 'free',
            status: 'active',
            ...update,
          })
          .select(SUBSCRIPTION_COLUMNS)
          .single();
    if (error) throw error;

    console.info('[platform-admin] subscription changed', {
      by: admin.email,
      account: id,
      update,
    });
    return NextResponse.json({ subscription: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
