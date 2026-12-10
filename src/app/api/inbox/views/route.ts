import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { VIEWS_MAX, parseViewInput } from '@/lib/inbox/saved-views'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** POST /api/inbox/views (any member) — save the caller's own inbox view (migration 078). */
export async function POST(request: Request) {
  let ctx
  try {
    ctx = await requireRole('viewer')
  } catch (err) {
    return toErrorResponse(err)
  }
  const body = await request.json().catch(() => null)
  const parsed = parseViewInput(body)
  if (!parsed.ok) {
    return NextResponse.json({ error: t(`inboxViews.${parsed.error}`), code: parsed.error }, { status: 400 })
  }

  const db = supabaseAdmin()
  const { count, error: countErr } = await db
    .from('inbox_views')
    .select('id', { count: 'exact', head: true })
    .eq('account_id', ctx.accountId)
    .eq('user_id', ctx.userId)
  if (countErr) return NextResponse.json({ error: countErr.message }, { status: 500 })
  if ((count ?? 0) >= VIEWS_MAX) {
    return NextResponse.json({ error: t('inboxViews.limit', { max: VIEWS_MAX }), code: 'limit' }, { status: 400 })
  }

  const { data, error } = await db
    .from('inbox_views')
    .insert({ account_id: ctx.accountId, user_id: ctx.userId, ...parsed.value })
    .select('id, name, filters')
    .single()
  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: t('inboxViews.duplicate'), code: 'duplicate' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ view: data }, { status: 201 })
}
