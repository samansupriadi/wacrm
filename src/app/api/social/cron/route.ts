// ============================================================
// GET /api/social/cron — publish due posts and finish Instagram videos.
// Run every minute by the scheduler (scripts/cron.sh).
// Auth: `x-cron-secret` = AUTOMATION_CRON_SECRET.
// ============================================================

import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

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
    return NextResponse.json(await runSocialCron());
  } catch (err) {
    console.error('[social cron] failed:', err);
    return NextResponse.json({ error: 'social cron failed' }, { status: 500 });
  }
}
