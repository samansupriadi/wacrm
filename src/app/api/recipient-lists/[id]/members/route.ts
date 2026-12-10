import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isUuid } from '@/lib/api/v1/pagination'
import { parseContactIds } from '@/lib/recipient-lists/validate'
import { chunk } from '@/lib/supabase/paged-query'
import { contactIdsErrorResponse, listNotFound } from '@/lib/recipient-lists/responses'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Add / remove contacts on a recipient list: `{ contact_ids: [...] }`,
// at most MEMBER_BATCH_MAX per request (the UI sends batches).

/** Slice size for `.in()` filters, keeping the PostgREST URL short. */
const IN_SLICE = 200

type Ctx = { params: Promise<{ id: string }> }

type Loaded =
  | { ok: false; response: Response }
  | { ok: true; id: string; accountId: string; ids: string[]; db: ReturnType<typeof supabaseAdmin> }

async function loadContext(request: Request, { params }: Ctx): Promise<Loaded> {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return { ok: false, response: toErrorResponse(err) }
  }

  const body = await request.json().catch(() => null)
  if (!body) {
    return { ok: false, response: NextResponse.json({ error: t('common.invalidJson') }, { status: 400 }) }
  }
  if (!isUuid(id)) return { ok: false, response: listNotFound() }

  const parsed = parseContactIds(body)
  if (!parsed.ok) return { ok: false, response: contactIdsErrorResponse(parsed.error) }

  const db = supabaseAdmin()
  const { data: list, error } = await db
    .from('recipient_lists')
    .select('id')
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle()
  if (error) return { ok: false, response: NextResponse.json({ error: error.message }, { status: 500 }) }
  if (!list) return { ok: false, response: listNotFound() }

  return { ok: true, id, accountId: ctx.accountId, ids: parsed.ids, db }
}

export async function POST(request: Request, context: Ctx): Promise<Response> {
  const loaded = await loadContext(request, context)
  if (!loaded.ok) return loaded.response
  const { id, accountId, ids, db } = loaded

  // Only this account's contacts may join (the composite FK would reject
  // others anyway; filtering first turns that into a count, not a 500).
  const valid: string[] = []
  for (const slice of chunk(ids, IN_SLICE)) {
    const { data, error } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', accountId)
      .in('id', slice)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    for (const row of data ?? []) valid.push(row.id as string)
  }

  if (valid.length > 0) {
    const { error } = await db.from('recipient_list_members').upsert(
      valid.map((contact_id) => ({ list_id: id, contact_id, account_id: accountId })),
      { onConflict: 'list_id,contact_id', ignoreDuplicates: true },
    )
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    // Touch the list so "last updated" reflects membership changes.
    await db
      .from('recipient_lists')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('account_id', accountId)
  }

  return NextResponse.json({ added: valid.length, skipped: ids.length - valid.length })
}

export async function DELETE(request: Request, context: Ctx): Promise<Response> {
  const loaded = await loadContext(request, context)
  if (!loaded.ok) return loaded.response
  const { id, accountId, ids, db } = loaded

  let removed = 0
  for (const slice of chunk(ids, IN_SLICE)) {
    const { data, error } = await db
      .from('recipient_list_members')
      .delete()
      .eq('list_id', id)
      .eq('account_id', accountId)
      .in('contact_id', slice)
      .select('contact_id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    removed += data?.length ?? 0
  }

  return NextResponse.json({ removed })
}
