// /api/admin/affiliates — platform operator view of the program.
//   GET   — settings, payout requests, top affiliates
//   PATCH — update settings
import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/billing/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { AFFILIATE_SETTINGS_COLUMNS } from '@/lib/affiliates';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

export async function GET() {
  try {
    await requirePlatformAdmin();
    const db = supabaseAdmin();
    const [settings, payouts, affiliates, commissions] = await Promise.all([
      db
        .from('affiliate_settings')
        .select(AFFILIATE_SETTINGS_COLUMNS)
        .maybeSingle(),
      db
        .from('affiliate_payouts')
        .select(
          'id, affiliate_account_id, amount_idr, status, bank_snapshot, note, requested_at, resolved_at'
        )
        .order('requested_at', { ascending: false })
        .limit(50),
      db
        .from('affiliates')
        .select('account_id, code, created_at')
        .order('created_at', { ascending: false })
        .limit(500),
      db
        .from('affiliate_commissions')
        .select('affiliate_account_id, amount_idr, status')
        .limit(10000),
    ]);

    const affRows = (affiliates.data ?? []) as {
      account_id: string;
      code: string;
      created_at: string;
    }[];
    const ids = [
      ...new Set([
        ...affRows.map((a) => a.account_id),
        ...((payouts.data ?? []) as { affiliate_account_id: string }[]).map(
          (p) => p.affiliate_account_id
        ),
      ]),
    ];
    const names = new Map<string, string>();
    const referredCount = new Map<string, number>();
    if (ids.length) {
      const [{ data: accs }, { data: referred }] = await Promise.all([
        db.from('accounts').select('id, name').in('id', ids),
        db
          .from('accounts')
          .select('referred_by_account_id')
          .in('referred_by_account_id', ids),
      ]);
      for (const a of (accs ?? []) as { id: string; name: string }[])
        names.set(a.id, a.name);
      for (const r of (referred ?? []) as {
        referred_by_account_id: string;
      }[]) {
        referredCount.set(
          r.referred_by_account_id,
          (referredCount.get(r.referred_by_account_id) ?? 0) + 1
        );
      }
    }
    const earned = new Map<string, number>();
    for (const c of (commissions.data ?? []) as {
      affiliate_account_id: string;
      amount_idr: number;
      status: string;
    }[]) {
      if (c.status === 'void') continue;
      earned.set(
        c.affiliate_account_id,
        (earned.get(c.affiliate_account_id) ?? 0) + Number(c.amount_idr)
      );
    }

    return NextResponse.json({
      settings: settings.data,
      payouts: ((payouts.data ?? []) as { affiliate_account_id: string }[]).map(
        (p) => ({
          ...p,
          affiliate_name: names.get(p.affiliate_account_id) ?? null,
        })
      ),
      affiliates: affRows
        .map((a) => ({
          ...a,
          name: names.get(a.account_id) ?? null,
          referred: referredCount.get(a.account_id) ?? 0,
          earned: earned.get(a.account_id) ?? 0,
        }))
        .sort((x, y) => y.earned - x.earned || y.referred - x.referred)
        .slice(0, 20),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const admin = await requirePlatformAdmin();
    const limit = checkRateLimit(
      `platform:affiliate:${admin.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);
    const b = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!b)
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 });

    const update: Record<string, unknown> = {};
    const num = (k: string, min: number, max: number, int = true) => {
      const v = b[k];
      if (v === undefined) return true;
      if (
        typeof v !== 'number' ||
        v < min ||
        v > max ||
        (int && !Number.isInteger(v))
      )
        return false;
      update[k] = v;
      return true;
    };
    if (
      !num('commission_percent', 0, 100, false) ||
      !num('recurring_months', 0, 120) ||
      !num('hold_days', 0, 365) ||
      !num('min_payout_idr', 0, 1_000_000_000)
    ) {
      return NextResponse.json({ error: 'Invalid value' }, { status: 400 });
    }
    if (b.is_enabled !== undefined) {
      if (typeof b.is_enabled !== 'boolean')
        return NextResponse.json(
          { error: 'Invalid is_enabled' },
          { status: 400 }
        );
      update.is_enabled = b.is_enabled;
    }
    if (!Object.keys(update).length)
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });

    const { data, error } = await supabaseAdmin()
      .from('affiliate_settings')
      .update(update)
      .eq('id', true)
      .select(AFFILIATE_SETTINGS_COLUMNS)
      .single();
    if (error) throw error;
    console.info('[platform-admin] affiliate settings changed', {
      by: admin.email,
      update,
    });
    return NextResponse.json({ settings: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
