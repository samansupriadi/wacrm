import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isUuid } from '@/lib/api/v1/pagination'
import { parseMemberIds } from '@/lib/divisions/validate'
import { divisionInputErrorResponse, divisionNotFound } from '@/lib/divisions/responses'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * PUT /api/divisions/:id/members — `{ user_ids }` becomes the division's
 * exact member set. Ids that are not members of the caller's account
 * are rejected rather than silently dropped.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('admin')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })
  if (!isUuid(id)) return divisionNotFound()

  const parsed = parseMemberIds(body)
  if (!parsed.ok) return divisionInputErrorResponse(parsed.error)

  const db = supabaseAdmin()
  const { data: division, error: divErr } = await db
    .from('divisions')
    .select('id')
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle()
  if (divErr) return NextResponse.json({ error: divErr.message }, { status: 500 })
  if (!division) return divisionNotFound()

  if (parsed.ids.length > 0) {
    const { data: profiles, error: profErr } = await db
      .from('profiles')
      .select('user_id')
      .eq('account_id', ctx.accountId)
      .in('user_id', parsed.ids)
    if (profErr) return NextResponse.json({ error: profErr.message }, { status: 500 })
    if ((profiles ?? []).length !== parsed.ids.length) {
      return divisionInputErrorResponse('invalid_members')
    }
  }

  let remove = db.from('division_members').delete().eq('division_id', id).eq('account_id', ctx.accountId)
  if (parsed.ids.length > 0) remove = remove.not('user_id', 'in', `(${parsed.ids.join(',')})`)
  const { error: delErr } = await remove
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })

  if (parsed.ids.length > 0) {
    const { error: upErr } = await db.from('division_members').upsert(
      parsed.ids.map((userId) => ({ division_id: id, user_id: userId, account_id: ctx.accountId })),
      { onConflict: 'division_id,user_id', ignoreDuplicates: true },
    )
    if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })
  }
  return NextResponse.json({ ok: true, user_ids: parsed.ids })
}
