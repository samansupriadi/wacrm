import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isUuid } from '@/lib/api/v1/pagination'
import { parseListInput } from '@/lib/recipient-lists/validate'
import {
  listInputErrorResponse,
  listNotFound,
  uniqueNameConflict,
} from '@/lib/recipient-lists/responses'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Rename / delete one recipient list. Every query is scoped by
// `account_id` because the service-role client bypasses RLS.

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })
  if (!isUuid(id)) return listNotFound()

  const parsed = parseListInput(body, { partial: true })
  if (!parsed.ok) return listInputErrorResponse(parsed.error)
  if (Object.keys(parsed.value).length === 0) return NextResponse.json({ ok: true })

  const { data, error } = await supabaseAdmin()
    .from('recipient_lists')
    .update(parsed.value)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select()
    .maybeSingle()

  if (error) {
    if (error.code === '23505') return uniqueNameConflict()
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!data) return listNotFound()
  return NextResponse.json({ recipient_list: data })
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }
  if (!isUuid(id)) return listNotFound()

  // Members go with the list (ON DELETE CASCADE); contacts are untouched.
  const { data, error } = await supabaseAdmin()
    .from('recipient_lists')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data || data.length === 0) return listNotFound()
  return NextResponse.json({ ok: true })
}
