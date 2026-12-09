// ============================================================
// GET /api/inbox/cron — close idle conversations and send CSAT
// surveys (migration 073). Run every minute by scripts/cron.sh.
// Auth: `x-cron-secret` = AUTOMATION_CRON_SECRET.
// ============================================================

import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

import { runInboxCron } from '@/lib/inbox/auto-resolve-runner';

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
    return NextResponse.json(await runInboxCron());
  } catch (err) {
    console.error('[inbox cron] failed:', err);
    return NextResponse.json({ error: 'inbox cron failed' }, { status: 500 });
  }
}
