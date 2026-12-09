import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { aiGuard } from '@/lib/billing/server'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { isUuid } from '@/lib/api/v1/pagination'
import { loadAiConfig } from '@/lib/ai/config'
import { retrieveKnowledge } from '@/lib/ai/knowledge'
import { generateReply } from '@/lib/ai/generate'
import { buildSystemPrompt } from '@/lib/ai/defaults'
import { evaluateTestCase } from '@/lib/ai/test-cases'
import { AiError } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/ai/test-cases/:id/run (admin+)
 *
 * Runs one saved question through the same path as the auto-reply bot
 * (knowledge retrieval + auto_reply prompt + configured provider), with
 * no WhatsApp involved, then stores the verdict. One case per request so
 * the UI can show progress and no request outlives a proxy timeout.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const aiBlocked = await aiGuard(accountId)
    if (aiBlocked) return aiBlocked
    if (!isUuid(id)) return NextResponse.json({ error: t('common.notFound') }, { status: 404 })

    const limit = checkRateLimit(`ai-test-cases:${userId}`, RATE_LIMITS.aiDraft)
    if (!limit.success) return rateLimitResponse(limit)

    const db = supabaseAdmin()
    const { data: testCase, error: caseErr } = await db
      .from('ai_test_cases')
      .select('id, question, expected_keywords, expect_handoff')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (caseErr) return NextResponse.json({ error: caseErr.message }, { status: 500 })
    if (!testCase) return NextResponse.json({ error: t('common.notFound') }, { status: 404 })

    const config = await loadAiConfig(supabase, accountId, { requireActive: false }).catch(() => {
      throw new AiError(t('ai.storedKeyUndecryptable'), { code: 'key_decrypt_failed', status: 400 })
    })
    if (!config) {
      return NextResponse.json({ error: t('ai.noAgentConfigured'), code: 'ai_not_configured' }, { status: 400 })
    }

    const runAt = new Date().toISOString()
    try {
      const knowledge = await retrieveKnowledge(supabase, accountId, config, testCase.question)
      const systemPrompt = buildSystemPrompt({ userPrompt: config.systemPrompt, mode: 'auto_reply', knowledge })
      const { text, handoff } = await generateReply({
        config,
        systemPrompt,
        messages: [{ role: 'user', content: testCase.question }],
      })
      const verdict = evaluateTestCase({ reply: text, handoff }, testCase)
      const { data, error } = await db
        .from('ai_test_cases')
        .update({
          last_run_at: runAt,
          last_passed: verdict.passed,
          last_reply: text.slice(0, 4000),
          last_handoff: handoff,
          last_error: null,
        })
        .eq('id', id)
        .eq('account_id', accountId)
        .select()
        .single()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ test_case: data, verdict })
    } catch (err) {
      if (!(err instanceof AiError)) throw err
      // Provider failure: record it on the case so the list shows why.
      const { data } = await db
        .from('ai_test_cases')
        .update({ last_run_at: runAt, last_passed: false, last_reply: null, last_handoff: null, last_error: err.message.slice(0, 500) })
        .eq('id', id)
        .eq('account_id', accountId)
        .select()
        .single()
      return NextResponse.json({ test_case: data, error: err.message, code: err.code }, { status: 502 })
    }
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
