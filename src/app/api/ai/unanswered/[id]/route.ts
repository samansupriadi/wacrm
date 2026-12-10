import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isUuid } from '@/lib/api/v1/pagination'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * PATCH /api/ai/unanswered/:id (agent+) — `{ resolved: boolean }` marks
 * an unanswered AI question (migration 076) as handled, e.g. after the
 * knowledge base was updated, or reopens it.
 */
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
  if (!body || typeof body.resolved !== 'boolean') {
    return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
  }
  if (!isUuid(id)) return NextResponse.json({ error: t('common.notFound') }, { status: 404 })

  const { data, error } = await supabaseAdmin()
    .from('ai_unanswered_questions')
    .update(
      body.resolved
        ? { resolved_at: new Date().toISOString(), resolved_by: ctx.userId }
        : { resolved_at: null, resolved_by: null },
    )
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id, resolved_at, resolved_by')
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
  return NextResponse.json({ question: data })
}
