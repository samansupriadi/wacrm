// ============================================================
// /api/social/posts — the content calendar.
//
//   GET  ?from=ISO&to=ISO   posts planned/published in the window
//                           (plus every draft), with
//                           per-target results
//   POST { caption, media[], targetIds[], mode, scheduledAt? }
//        mode 'draft'    → saved as an idea
//        mode 'schedule' → published by the scheduler at scheduledAt
//        mode 'now'      → published right away (response waits)
// Reading: any member. Writing: agent+.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { suspendedGuard } from '@/lib/billing/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import { claimPost, runPost } from '@/lib/social/service';
import { parsePostInput, postRow, POST_COLUMNS } from '@/lib/social/posts';

export const maxDuration = 60;

const t = getT('Social.errors');

function parseErrorResponse(error: string, issues?: unknown) {
  return NextResponse.json(
    { error: t(error), issues: issues ?? [] },
    { status: 400 }
  );
}

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('viewer');
    const url = new URL(request.url);
    const from = Date.parse(url.searchParams.get('from') ?? '');
    const to = Date.parse(url.searchParams.get('to') ?? '');
    const db = supabaseAdmin();
    let q = db
      .from('social_posts')
      .select(POST_COLUMNS)
      .eq('account_id', ctx.accountId)
      .order('scheduled_at', { ascending: true, nullsFirst: true })
      .limit(500);
    if (Number.isFinite(from) && Number.isFinite(to)) {
      const f = new Date(from).toISOString();
      const tt = new Date(to).toISOString();
      q = q.or(
        `and(scheduled_at.gte.${f},scheduled_at.lt.${tt}),and(scheduled_at.is.null,published_at.gte.${f},published_at.lt.${tt}),status.eq.draft`
      );
    }
    const { data, error } = await q;
    if (error) throw error;
    return NextResponse.json({ posts: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent');
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const db = supabaseAdmin();
    const parsed = await parsePostInput(db, ctx.accountId, body);
    if (!parsed.ok) return parseErrorResponse(parsed.error, parsed.issues);
    if (parsed.input.mode !== 'draft') {
      const blocked = await suspendedGuard(ctx.accountId);
      if (blocked) return blocked;
    }

    const { data, error } = await db
      .from('social_posts')
      .insert({
        account_id: ctx.accountId,
        created_by: ctx.userId,
        ...postRow(parsed.input),
      })
      .select('id')
      .single();
    if (error) throw error;

    let status = parsed.input.mode === 'draft' ? 'draft' : 'scheduled';
    if (parsed.input.mode === 'now' && (await claimPost(db, data.id))) {
      status = await runPost(data.id);
    }
    return NextResponse.json({ id: data.id, status });
  } catch (err) {
    return toErrorResponse(err);
  }
}
