// ============================================================
// GET /api/social/analytics?days=7|30|90 — published results with
// their synced metrics, plus post status counts. The page aggregates
// (in the viewer's timezone). Any member.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';

const ALLOWED_DAYS = new Set([7, 30, 90]);

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('viewer');
    const raw = Number(new URL(request.url).searchParams.get('days'));
    const days = ALLOWED_DAYS.has(raw) ? raw : 30;
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const db = supabaseAdmin();

    const [results, posts] = await Promise.all([
      db
        .from('social_post_results')
        .select(
          'id, post_id, platform, target_name, permalink, published_at, metrics, metrics_at, social_posts(caption)'
        )
        .eq('account_id', ctx.accountId)
        .eq('status', 'published')
        .gte('published_at', since)
        .order('published_at', { ascending: false })
        .limit(1000),
      db
        .from('social_posts')
        .select('status')
        .eq('account_id', ctx.accountId)
        .in('status', ['published', 'partial', 'failed'])
        .gte('published_at', since)
        .limit(5000),
    ]);
    if (results.error) throw results.error;

    const statusCounts: Record<string, number> = {
      published: 0,
      partial: 0,
      failed: 0,
    };
    for (const p of posts.data ?? [])
      statusCounts[p.status as string] =
        (statusCounts[p.status as string] ?? 0) + 1;

    // Failed posts never get published_at; count them by update time.
    const { count: failed } = await db
      .from('social_posts')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', ctx.accountId)
      .eq('status', 'failed')
      .gte('updated_at', since);
    statusCounts.failed = failed ?? statusCounts.failed;

    return NextResponse.json({
      days,
      results: (results.data ?? []).map((r) => ({
        id: r.id,
        postId: r.post_id,
        platform: r.platform,
        targetName: r.target_name,
        permalink: r.permalink,
        publishedAt: r.published_at,
        metrics: r.metrics,
        metricsAt: r.metrics_at,
        caption: (
          (r.social_posts as unknown as { caption?: string } | null)?.caption ??
          ''
        ).slice(0, 160),
      })),
      statusCounts,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
