// /api/admin/announcements — platform operator manages banners.
//   GET  — all announcements, newest first
//   POST — create one
import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/billing/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  ANNOUNCEMENT_COLUMNS,
  parseAnnouncementInput,
} from '@/lib/announcements';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

export async function GET() {
  try {
    await requirePlatformAdmin();
    const { data, error } = await supabaseAdmin()
      .from('announcements')
      .select(ANNOUNCEMENT_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    return NextResponse.json({ announcements: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requirePlatformAdmin();
    const limit = checkRateLimit(
      `platform:announce:${admin.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);
    const parsed = parseAnnouncementInput(
      await request.json().catch(() => null),
      { partial: false }
    );
    if (!parsed.ok)
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { data, error } = await supabaseAdmin()
      .from('announcements')
      .insert(parsed.value)
      .select(ANNOUNCEMENT_COLUMNS)
      .single();
    if (error) throw error;
    return NextResponse.json({ announcement: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
