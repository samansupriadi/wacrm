// ============================================================
// /api/social/bio — the account's link-in-bio page.
//
//   GET  → { page | null, suggestedSlug }       any member
//   PUT  { slug, title, bio, avatar_url, theme, links[],
//          whatsapp_number, whatsapp_text, published }   admin
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { parseBioInput, slugify } from '@/lib/social/bio';

const t = getT('Social.bio.errors');

const COLUMNS =
  'slug, title, bio, avatar_url, theme, links, whatsapp_number, whatsapp_text, published, views, clicks, updated_at';

export async function GET() {
  try {
    const ctx = await requireRole('viewer');
    const db = supabaseAdmin();
    const [{ data: page }, { data: account }] = await Promise.all([
      db
        .from('bio_pages')
        .select(COLUMNS)
        .eq('account_id', ctx.accountId)
        .maybeSingle(),
      db.from('accounts').select('name').eq('id', ctx.accountId).maybeSingle(),
    ]);
    return NextResponse.json({
      page: page ?? null,
      accountName: (account?.name as string | undefined) ?? '',
      suggestedSlug: slugify((account?.name as string | undefined) ?? ''),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const lim = checkRateLimit(`admin:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!lim.success) return rateLimitResponse(lim);

    const parsed = parseBioInput(await request.json().catch(() => null));
    if (!parsed.ok) {
      return NextResponse.json(
        { error: t(parsed.error), code: parsed.error },
        { status: 400 }
      );
    }
    const db = supabaseAdmin();
    const { data, error } = await db
      .from('bio_pages')
      .upsert(
        { account_id: ctx.accountId, ...parsed.value },
        { onConflict: 'account_id' }
      )
      .select(COLUMNS)
      .single();
    if (error) {
      if (error.code === '23505') {
        return NextResponse.json(
          { error: t('slugTaken'), code: 'slugTaken' },
          { status: 409 }
        );
      }
      throw error;
    }
    return NextResponse.json({ page: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
