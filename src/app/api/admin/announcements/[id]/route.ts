// /api/admin/announcements/[id] — PATCH (edit, toggle) / DELETE.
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

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const admin = await requirePlatformAdmin();
    const limit = checkRateLimit(
      `platform:announce:${admin.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);
    const { id } = await params;
    if (!UUID_RE.test(id))
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const parsed = parseAnnouncementInput(
      await request.json().catch(() => null),
      { partial: true }
    );
    if (!parsed.ok)
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    if (Object.keys(parsed.value).length === 0) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    }
    const { data, error } = await supabaseAdmin()
      .from('announcements')
      .update(parsed.value)
      .eq('id', id)
      .select(ANNOUNCEMENT_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!data)
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ announcement: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    await requirePlatformAdmin();
    const { id } = await params;
    if (!UUID_RE.test(id))
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const { error } = await supabaseAdmin()
      .from('announcements')
      .delete()
      .eq('id', id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
