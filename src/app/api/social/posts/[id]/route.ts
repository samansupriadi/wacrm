// ============================================================
// /api/social/posts/[id]
//   PATCH  same body as POST /api/social/posts — edit a draft,
//          scheduled or failed post (published ones are history)
//   DELETE remove it from the calendar (not while publishing; this
//          does not delete anything already live on the platforms)
// agent+.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { suspendedGuard } from '@/lib/billing/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import { claimPost, runPost } from '@/lib/social/service';
import { parsePostInput, postRow } from '@/lib/social/posts';

export const maxDuration = 60;

const t = getT('Social.errors');
type Ctx = { params: Promise<{ id: string }> };
const EDITABLE = ['draft', 'scheduled', 'failed'];

export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const ctx = await requireRole('agent');
    const { id } = await params;
    const db = supabaseAdmin();
    const { data: post } = await db
      .from('social_posts')
      .select('id, status')
      .eq('account_id', ctx.accountId)
      .eq('id', id)
      .maybeSingle();
    if (!post)
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    if (!EDITABLE.includes(post.status)) {
      return NextResponse.json({ error: t('notEditable') }, { status: 409 });
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const parsed = await parsePostInput(db, ctx.accountId, body);
    if (!parsed.ok) {
      return NextResponse.json(
        { error: t(parsed.error), issues: parsed.issues ?? [] },
        { status: 400 }
      );
    }
    if (parsed.input.mode !== 'draft') {
      const blocked = await suspendedGuard(ctx.accountId);
      if (blocked) return blocked;
    }

    // A failed post is being re-planned: forget its old attempts.
    await db
      .from('social_post_results')
      .delete()
      .eq('post_id', id)
      .neq('status', 'published');
    const { data: updated } = await db
      .from('social_posts')
      .update({ ...postRow(parsed.input), published_at: null })
      .eq('id', id)
      .in('status', EDITABLE)
      .select('id');
    if (!updated?.length)
      return NextResponse.json({ error: t('notEditable') }, { status: 409 });

    let status = parsed.input.mode === 'draft' ? 'draft' : 'scheduled';
    if (parsed.input.mode === 'now' && (await claimPost(db, id)))
      status = await runPost(id);
    return NextResponse.json({ id, status });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    const ctx = await requireRole('agent');
    const { id } = await params;
    const { data, error } = await supabaseAdmin()
      .from('social_posts')
      .delete()
      .eq('account_id', ctx.accountId)
      .eq('id', id)
      .neq('status', 'publishing')
      .select('id');
    if (error) throw error;
    if (!data?.length)
      return NextResponse.json({ error: t('notDeletable') }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
