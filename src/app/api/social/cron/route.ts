// ============================================================
// GET /api/social/cron — publish due posts, finish Instagram videos,
// then refresh comments and metrics of recent posts.
// Run every minute by the scheduler (scripts/cron.sh).
// Auth: `x-cron-secret` = AUTOMATION_CRON_SECRET.
// ============================================================

import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { runCommentRules } from '@/lib/social/comment-automation';
import { runEngageSync } from '@/lib/social/engage-service';
import { runSocialCron } from '@/lib/social/service';

export const maxDuration = 60;

export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 });
  }
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '');
  const want = Buffer.from(expected);
  if (supplied.length !== want.length || !timingSafeEqual(supplied, want)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const publish = await runSocialCron();
    // Engagement is secondary: its failure must not fail publishing.
    const engage = await runEngageSync().catch((err) => {
      console.error('[social cron] engage sync failed:', err);
      return { synced: 0, failed: 0, errors: ['engage sync failed'] };
    });
    const rules = await runCommentRules(supabaseAdmin()).catch((err) => {
      console.error('[social cron] comment rules failed:', err);
      return null;
    });
    return NextResponse.json({ ...publish, engage, rules });
  } catch (err) {
    console.error('[social cron] failed:', err);
    return NextResponse.json({ error: 'social cron failed' }, { status: 500 });
  }
}
