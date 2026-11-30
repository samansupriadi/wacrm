// ============================================================
// GET /api/billing/cron — billing housekeeping, run by a scheduler.
//
//   - reminder emails: trial / plan ending soon, and ended
//   - abandoned checkouts (pending > 48h) → expired
//
// Auth: `x-cron-secret` header = AUTOMATION_CRON_SECRET (the same
// shared secret as /api/automations/cron). Run it every hour or so;
// each email is sent at most once per billing cycle.
// ============================================================

import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

import {
  expireStalePendingInvoices,
  runBillingReminders,
} from '@/lib/billing/reminders';
import { emailConfigured } from '@/lib/email/send';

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

  const expiredInvoices = await expireStalePendingInvoices();
  // Without an email provider there is nothing to send, and claiming
  // would mark reminders as delivered — so skip the run entirely.
  const reminders = emailConfigured()
    ? await runBillingReminders()
    : { checked: 0, sent: 0, skipped: 0, emailConfigured: false };

  return NextResponse.json({ reminders, expiredInvoices });
}
