import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { TEST_CASES_MAX, parseTestCaseInput } from '@/lib/ai/test-cases'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/ai/test-cases (admin+) — save a test question for the AI
 * agent (migration 076). Reads go through the RLS-scoped client.
 */
export async function POST(request: Request) {
  let ctx
  try {
    ctx = await requireRole('admin')
  } catch (err) {
    return toErrorResponse(err)
  }

  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: t('common.invalidJson') }, { status: 400 })
  const parsed = parseTestCaseInput(body)
  if (!parsed.ok) {
    return NextResponse.json({ error: t(`aiTestCases.${parsed.error}`), code: parsed.error }, { status: 400 })
  }

  const db = supabaseAdmin()
  const { count, error: countErr } = await db
    .from('ai_test_cases')
    .select('id', { count: 'exact', head: true })
    .eq('account_id', ctx.accountId)
  if (countErr) return NextResponse.json({ error: countErr.message }, { status: 500 })
  if ((count ?? 0) >= TEST_CASES_MAX) {
    return NextResponse.json(
      { error: t('aiTestCases.limit', { max: TEST_CASES_MAX }), code: 'limit' },
      { status: 400 },
    )
  }

  const { data, error } = await db
    .from('ai_test_cases')
    .insert({ account_id: ctx.accountId, created_by: ctx.userId, ...parsed.value })
    .select()
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ test_case: data }, { status: 201 })
}
