import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { parseDivisionInput } from '@/lib/divisions/validate'
import { divisionInputErrorResponse, divisionNameTaken } from '@/lib/divisions/responses'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Divisions (migration 075). Reads go through the RLS-scoped browser
// client; writes are admin-only and go through here with the
// service-role client, so the account scope is enforced explicitly.

export async function POST(request: Request) {
  let ctx
  try {
    ctx = await requireRole('admin')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })

  const parsed = parseDivisionInput(body, { partial: false })
  if (!parsed.ok) return divisionInputErrorResponse(parsed.error)

  const { data, error } = await supabaseAdmin()
    .from('divisions')
    .insert({
      account_id: ctx.accountId,
      name: parsed.value.name,
      mask_contacts: parsed.value.mask_contacts ?? false,
    })
    .select()
    .single()

  if (error) {
    if (error.code === '23505') return divisionNameTaken()
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ division: data }, { status: 201 })
}
