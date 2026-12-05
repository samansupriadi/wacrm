// POST /api/admin/affiliates/payouts/[id] — { status: 'paid'|'rejected', note? }
// Mark a payout request as transferred (settles its commissions) or
// reject it (releases them).
import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/billing/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requirePlatformAdmin();
    const limit = checkRateLimit(
      `platform:payout:${admin.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);
    const { id } = await params;
    if (!UUID_RE.test(id))
      return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const b = (await request.json().catch(() => null)) as {
      status?: unknown;
      note?: unknown;
    } | null;
    if (b?.status !== 'paid' && b?.status !== 'rejected') {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    }
    const note =
      typeof b.note === 'string' ? b.note.trim().slice(0, 500) || null : null;

    const { data, error } = await supabaseAdmin().rpc(
      'resolve_affiliate_payout',
      {
        p_payout: id,
        p_status: b.status,
        p_note: note,
      }
    );
    if (error) throw error;
    if (!data)
      return NextResponse.json(
        { error: 'Payout is not open' },
        { status: 409 }
      );
    console.info('[platform-admin] payout resolved', {
      by: admin.email,
      id,
      status: b.status,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
