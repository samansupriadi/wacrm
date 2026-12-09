import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { parseListInput } from '@/lib/recipient-lists/validate'
import { listInputErrorResponse, uniqueNameConflict } from '@/lib/recipient-lists/responses'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Saved broadcast recipient lists (migration 070). Reads go straight
// through the RLS-scoped browser client; this route only creates. The
// service-role client bypasses RLS, so the role check and account scope
// are enforced here.

export async function POST(request: Request) {
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })

  const parsed = parseListInput(body, { partial: false })
  if (!parsed.ok) return listInputErrorResponse(parsed.error)

  const { data, error } = await supabaseAdmin()
    .from('recipient_lists')
    .insert({
      account_id: ctx.accountId,
      created_by: ctx.userId,
      name: parsed.value.name,
      description: parsed.value.description ?? '',
    })
    .select()
    .single()

  if (error) {
    if (error.code === '23505') return uniqueNameConflict()
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ recipient_list: data }, { status: 201 })
}
