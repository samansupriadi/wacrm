// ============================================================
// /api/admin/plans/[id]
//
//   PATCH — edit a plan's name, description, price and limits.
//           Platform admin only. Limits: integer ≥ 0, or null for
//           unlimited (max_members must be ≥ 1 when set).
// ============================================================

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/billing/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { PLAN_COLUMNS } from '@/lib/billing/plans';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const LIMIT_FIELDS = [
  'max_members',
  'max_contacts',
  'max_broadcasts_per_month',
] as const;
const BOOL_FIELDS = ['ai_enabled', 'api_enabled', 'is_public'] as const;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requirePlatformAdmin();
    const limit = checkRateLimit(
      `platform:plan:${admin.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body)
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 });

    const update: Record<string, unknown> = {};
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        return NextResponse.json({ error: 'Invalid name' }, { status: 400 });
      }
      update.name = body.name.trim().slice(0, 60);
    }
    if (body.description !== undefined) {
      if (typeof body.description !== 'string') {
        return NextResponse.json(
          { error: 'Invalid description' },
          { status: 400 }
        );
      }
      update.description = body.description.slice(0, 300);
    }
    if (body.price_monthly_idr !== undefined) {
      const n = body.price_monthly_idr;
      if (
        typeof n !== 'number' ||
        !Number.isInteger(n) ||
        n < 0 ||
        n > 1_000_000_000
      ) {
        return NextResponse.json({ error: 'Invalid price' }, { status: 400 });
      }
      update.price_monthly_idr = n;
    }
    for (const f of LIMIT_FIELDS) {
      const v = body[f];
      if (v === undefined) continue;
      const min = f === 'max_members' ? 1 : 0;
      if (
        v !== null &&
        (typeof v !== 'number' ||
          !Number.isInteger(v) ||
          v < min ||
          v > 100_000_000)
      ) {
        return NextResponse.json({ error: `Invalid ${f}` }, { status: 400 });
      }
      update[f] = v;
    }
    for (const f of BOOL_FIELDS) {
      const v = body[f];
      if (v === undefined) continue;
      if (typeof v !== 'boolean')
        return NextResponse.json({ error: `Invalid ${f}` }, { status: 400 });
      update[f] = v;
    }
    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin()
      .from('plans')
      .update(update)
      .eq('id', id)
      .select(PLAN_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!data)
      return NextResponse.json({ error: 'Plan not found' }, { status: 404 });

    console.info('[platform-admin] plan changed', {
      by: admin.email,
      plan: id,
      update,
    });
    return NextResponse.json({ plan: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
