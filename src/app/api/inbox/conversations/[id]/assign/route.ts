import { NextResponse, after } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { fireConversationAssigned } from '@/lib/automations/assignment-trigger'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

type Params = { params: Promise<{ id: string }> }

/**
 * POST /api/inbox/conversations/[id]/assign  (agent+)
 *
 * Body: { agent_id: string | null }
 *
 * Sets or clears the conversation's assignee from the inbox. The write
 * goes through the caller's RLS-scoped client — the same permissions
 * the inbox had when it updated the row directly — and returns the
 * stored assignee, which the database may have rejected (a non-member
 * id is nulled by a trigger; see resolveAssignmentResult).
 *
 * When the assignee actually changes to an agent, the account's
 * `conversation_assigned` automations run after the response.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`inbox-assign:${userId}`, RATE_LIMITS.send)
    if (!limit.success) return rateLimitResponse(limit)

    const { id } = await params
    const body = await request.json().catch(() => null)
    const agentId = body?.agent_id
    if (agentId !== null && (typeof agentId !== 'string' || agentId === '')) {
      return NextResponse.json({ error: t('inbox.agentIdRequired') }, { status: 400 })
    }

    const { data: before, error: readErr } = await supabase
      .from('conversations')
      .select('assigned_agent_id')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (readErr) {
      console.error('[inbox/assign] lookup error:', readErr)
      return NextResponse.json({ error: t('common.failedToLoadConversation') }, { status: 500 })
    }
    if (!before) {
      return NextResponse.json({ error: t('common.conversationNotFound') }, { status: 404 })
    }

    const { data: after_, error: upErr } = await supabase
      .from('conversations')
      .update({ assigned_agent_id: agentId })
      .eq('id', id)
      .eq('account_id', accountId)
      .select('assigned_agent_id')
      .single()
    if (upErr) {
      console.error('[inbox/assign] update error:', upErr)
      return NextResponse.json({ error: t('inbox.assignFailed') }, { status: 500 })
    }

    const stored = (after_?.assigned_agent_id as string | null) ?? null
    if (stored && stored !== before.assigned_agent_id) {
      after(() =>
        fireConversationAssigned({ accountId, conversationId: id, agentId: stored }),
      )
    }

    return NextResponse.json({ assigned_agent_id: stored })
  } catch (err) {
    return toErrorResponse(err)
  }
}
