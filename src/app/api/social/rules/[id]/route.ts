// /api/social/rules/:id — PATCH (full update or { active }) / DELETE. admin.

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { RULE_COLUMNS, validateRuleTargets } from '@/lib/social/rules-server';
import { parseRuleInput } from '@/lib/social/rules';

const t = getT('Social.rules.errors');

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const ctx = await requireRole('admin');
    const lim = checkRateLimit(`admin:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!lim.success) return rateLimitResponse(lim);
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const db = supabaseAdmin();

    let patch: Record<string, unknown>;
    if (
      body &&
      Object.keys(body).length === 1 &&
      typeof body.active === 'boolean'
    ) {
      patch = { active: body.active };
    } else {
      const parsed = parseRuleInput(body);
      if (!parsed.ok)
        return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
      if (!(await validateRuleTargets(db, ctx.accountId, parsed.value)))
        return NextResponse.json(
          { error: t('unknownAccount') },
          { status: 400 }
        );
      patch = { ...parsed.value };
    }
    const { data, error } = await db
      .from('social_comment_rules')
      .update(patch)
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select(RULE_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!data)
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    return NextResponse.json({ rule: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const ctx = await requireRole('admin');
    const { error } = await supabaseAdmin()
      .from('social_comment_rules')
      .delete()
      .eq('id', id)
      .eq('account_id', ctx.accountId);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
