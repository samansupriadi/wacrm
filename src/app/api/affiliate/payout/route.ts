// POST /api/affiliate/payout — request a payout of the available balance.
// Admin+. The amount and the commissions it covers are decided by the
// request_affiliate_payout SQL function, never by the client.
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { payoutErrorKey } from '@/lib/affiliates';

const t = getT('Affiliate.errors');

export async function POST() {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(
      `affiliate:payout:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { data, error } = await supabaseAdmin().rpc(
      'request_affiliate_payout',
      {
        p_affiliate: ctx.accountId,
      }
    );
    if (error) {
      const key = payoutErrorKey(error);
      if (key) return NextResponse.json({ error: t(key) }, { status: 400 });
      if (String(error.message).includes('affiliate:not_found')) {
        return NextResponse.json({ error: t('notJoined') }, { status: 404 });
      }
      throw error;
    }
    return NextResponse.json({ payoutId: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
