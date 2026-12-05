// ============================================================
// /api/social/comments — comments on our Facebook / Instagram posts.
//
//   GET  ?status=new|done|all&platform=facebook|instagram
//        newest first, with the post caption and target name
//   POST { action: 'sync' }  pull fresh comments + metrics now (agent+)
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { COMMENT_COLUMNS, runEngageSync } from '@/lib/social/engage-service';

export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('viewer');
    const url = new URL(request.url);
    const status = url.searchParams.get('status') ?? 'new';
    const platform = url.searchParams.get('platform');
    const db = supabaseAdmin();

    let q = db
      .from('social_comments')
      .select(COMMENT_COLUMNS)
      .eq('account_id', ctx.accountId)
      .eq('is_own', false)
      .order('commented_at', { ascending: false })
      .limit(200);
    if (status === 'new' || status === 'done') q = q.eq('status', status);
    if (platform === 'facebook' || platform === 'instagram')
      q = q.eq('platform', platform);
    const { data, error } = await q;
    if (error) throw error;

    // Our replies to the listed comments, to show the thread.
    const ids = (data ?? []).map((c) => c.external_id as string);
    const { data: replies } = ids.length
      ? await db
          .from('social_comments')
          .select('id, parent_external_id, text, commented_at, author_name')
          .eq('account_id', ctx.accountId)
          .eq('is_own', true)
          .in('parent_external_id', ids)
          .order('commented_at')
      : { data: [] };

    const { count } = await db
      .from('social_comments')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', ctx.accountId)
      .eq('is_own', false)
      .eq('status', 'new');

    return NextResponse.json({
      comments: data ?? [],
      replies: replies ?? [],
      newCount: count ?? 0,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent');
    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
    } | null;
    if (body?.action !== 'sync') {
      return NextResponse.json({ error: 'Bad request' }, { status: 400 });
    }
    const limit = checkRateLimit(
      `social-sync:${ctx.accountId}`,
      RATE_LIMITS.socialSync
    );
    if (!limit.success) return rateLimitResponse(limit);
    const out = await runEngageSync({ accountId: ctx.accountId, limit: 20 });
    return NextResponse.json(out);
  } catch (err) {
    return toErrorResponse(err);
  }
}
