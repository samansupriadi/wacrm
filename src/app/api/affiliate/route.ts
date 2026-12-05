// ============================================================
// /api/affiliate — the caller's account in the affiliate program.
//   GET   — settings, membership, stats, commissions, payouts (admin+)
//   POST  — join: create the account's referral code (admin+)
//   PATCH — save bank details for payouts (admin+)
// ============================================================
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import {
  AFFILIATE_SETTINGS_COLUMNS,
  generateReferralCode,
  parseBankDetails,
  type AffiliateSettings,
} from '@/lib/affiliates';

const t = getT('Affiliate.errors');

async function loadSettings(): Promise<AffiliateSettings | null> {
  const { data } = await supabaseAdmin()
    .from('affiliate_settings')
    .select(AFFILIATE_SETTINGS_COLUMNS)
    .maybeSingle();
  return (data as AffiliateSettings | null) ?? null;
}

export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const db = supabaseAdmin();
    const settings = await loadSettings();

    const { data: affiliate } = await db
      .from('affiliates')
      .select(
        'code, bank_name, bank_account_number, bank_account_holder, created_at'
      )
      .eq('account_id', ctx.accountId)
      .maybeSingle();

    if (!affiliate) {
      return NextResponse.json({ settings, affiliate: null });
    }

    const [referred, commissions, payouts, available] = await Promise.all([
      db
        .from('accounts')
        .select('id', { count: 'exact', head: true })
        .eq('referred_by_account_id', ctx.accountId),
      db
        .from('affiliate_commissions')
        .select(
          'id, referred_account_id, invoice_amount_idr, percent, amount_idr, status, payout_id, created_at'
        )
        .eq('affiliate_account_id', ctx.accountId)
        .order('created_at', { ascending: false })
        .limit(200),
      db
        .from('affiliate_payouts')
        .select('id, amount_idr, status, note, requested_at, resolved_at')
        .eq('affiliate_account_id', ctx.accountId)
        .order('requested_at', { ascending: false })
        .limit(20),
      db.rpc('affiliate_available_idr', { p_affiliate: ctx.accountId }),
    ]);

    const rows = (commissions.data ?? []) as {
      id: string;
      referred_account_id: string | null;
      invoice_amount_idr: number;
      percent: number;
      amount_idr: number;
      status: 'pending' | 'paid' | 'void';
      payout_id: string | null;
      created_at: string;
    }[];

    // Referred account names, for the commission list.
    const ids = [
      ...new Set(rows.map((r) => r.referred_account_id).filter(Boolean)),
    ] as string[];
    const names = new Map<string, string>();
    if (ids.length) {
      const { data } = await db
        .from('accounts')
        .select('id, name')
        .in('id', ids);
      for (const a of (data ?? []) as { id: string; name: string }[])
        names.set(a.id, a.name);
    }

    const sum = (f: (r: (typeof rows)[number]) => boolean) =>
      rows.filter(f).reduce((s, r) => s + Number(r.amount_idr), 0);
    const payingAccounts = new Set(rows.map((r) => r.referred_account_id)).size;

    return NextResponse.json({
      settings,
      affiliate,
      stats: {
        referred: referred.count ?? 0,
        paying: payingAccounts,
        earned: sum((r) => r.status !== 'void'),
        paid: sum((r) => r.status === 'paid'),
        available: Number(available.data ?? 0),
        onHold:
          sum((r) => r.status === 'pending' && !r.payout_id) -
          Number(available.data ?? 0),
        inPayout: sum((r) => r.status === 'pending' && !!r.payout_id),
      },
      commissions: rows.slice(0, 50).map((r) => ({
        ...r,
        referred_name: r.referred_account_id
          ? (names.get(r.referred_account_id) ?? null)
          : null,
      })),
      payouts: payouts.data ?? [],
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST() {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(
      `affiliate:join:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const settings = await loadSettings();
    if (!settings?.is_enabled) {
      return NextResponse.json({ error: t('disabled') }, { status: 403 });
    }

    const db = supabaseAdmin();
    const { data: existing } = await db
      .from('affiliates')
      .select('code')
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (existing) return NextResponse.json({ code: existing.code });

    // Random suffix collisions are rare; retry a few times on the UNIQUE index.
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateReferralCode(ctx.account.name);
      const { error } = await db
        .from('affiliates')
        .insert({ account_id: ctx.accountId, code });
      if (!error) return NextResponse.json({ code }, { status: 201 });
      if (error.code !== '23505') throw error;
      const { data: raced } = await db
        .from('affiliates')
        .select('code')
        .eq('account_id', ctx.accountId)
        .maybeSingle();
      if (raced) return NextResponse.json({ code: raced.code });
    }
    return NextResponse.json({ error: t('joinFailed') }, { status: 500 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(
      `affiliate:bank:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const parsed = parseBankDetails(await request.json().catch(() => null));
    if (!parsed.ok)
      return NextResponse.json({ error: t('bankInvalid') }, { status: 400 });

    const { data, error } = await supabaseAdmin()
      .from('affiliates')
      .update(parsed.value)
      .eq('account_id', ctx.accountId)
      .select('account_id')
      .maybeSingle();
    if (error) throw error;
    if (!data)
      return NextResponse.json({ error: t('notJoined') }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
