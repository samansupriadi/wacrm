import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isUuid } from '@/lib/api/v1/pagination'
import { parseDivisionInput } from '@/lib/divisions/validate'
import {
  divisionInputErrorResponse,
  divisionNameTaken,
  divisionNotFound,
} from '@/lib/divisions/responses'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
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

  const parsed = parseDivisionInput(body, { partial: true })
  if (!parsed.ok) return divisionInputErrorResponse(parsed.error)
  if (Object.keys(parsed.value).length === 0) return NextResponse.json({ ok: true })

  const { data, error } = await supabaseAdmin()
    .from('divisions')
    .update(parsed.value)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select()
    .maybeSingle()

  if (error) {
    if (error.code === '23505') return divisionNameTaken()
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!data) return divisionNotFound()
  return NextResponse.json({ division: data })
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('admin')
  } catch (err) {
    return toErrorResponse(err)
  }
  if (!isUuid(id)) return divisionNotFound()

  // Members go with it (CASCADE); conversations keep existing with
  // division_id cleared (ON DELETE SET NULL (division_id)).
  const { data, error } = await supabaseAdmin()
    .from('divisions')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data || data.length === 0) return divisionNotFound()
  return NextResponse.json({ ok: true })
}
