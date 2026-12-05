// POST /api/social/posts/[id]/retry — publish again to the targets that
// failed (failed / partially published posts). agent+.

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { suspendedGuard } from '@/lib/billing/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import { runPost } from '@/lib/social/service';

export const maxDuration = 60;

const t = getT('Social.errors');
type Ctx = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Ctx) {
  try {
    const ctx = await requireRole('agent');
    const blocked = await suspendedGuard(ctx.accountId);
    if (blocked) return blocked;
    const { id } = await params;
    const { data } = await supabaseAdmin()
      .from('social_posts')
      .update({ status: 'publishing', locked_at: new Date().toISOString() })
      .eq('account_id', ctx.accountId)
      .eq('id', id)
      .in('status', ['failed', 'partial'])
      .select('id');
    if (!data?.length)
      return NextResponse.json({ error: t('notRetryable') }, { status: 409 });
    return NextResponse.json({ id, status: await runPost(id) });
  } catch (err) {
    return toErrorResponse(err);
  }
}
