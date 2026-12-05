// ============================================================
// /api/social/rules — comment auto-reply rules.
//   GET   any member
//   POST  create (admin)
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
import { RULE_COLUMNS, validateRuleTargets } from '@/lib/social/rules-server';
import { parseRuleInput } from '@/lib/social/rules';

const t = getT('Social.rules.errors');

export async function GET() {
  try {
    const ctx = await requireRole('viewer');
    const { data, error } = await supabaseAdmin()
      .from('social_comment_rules')
      .select(RULE_COLUMNS)
      .eq('account_id', ctx.accountId)
      .order('created_at');
    if (error) throw error;
    return NextResponse.json({ rules: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const lim = checkRateLimit(`admin:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!lim.success) return rateLimitResponse(lim);
    const parsed = parseRuleInput(await request.json().catch(() => null));
    if (!parsed.ok)
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    const db = supabaseAdmin();
    if (!(await validateRuleTargets(db, ctx.accountId, parsed.value)))
      return NextResponse.json({ error: t('unknownAccount') }, { status: 400 });
    const { count } = await db
      .from('social_comment_rules')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', ctx.accountId);
    if ((count ?? 0) >= 50)
      return NextResponse.json({ error: t('tooMany') }, { status: 400 });
    const { data, error } = await db
      .from('social_comment_rules')
      .insert({
        account_id: ctx.accountId,
        created_by: ctx.userId,
        ...parsed.value,
      })
      .select(RULE_COLUMNS)
      .single();
    if (error) throw error;
    return NextResponse.json({ rule: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
