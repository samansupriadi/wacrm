import { supabaseAdmin } from './admin-client'
import { runAutomationsForTrigger } from './engine'

export interface ConversationAssignedInput {
  accountId: string
  conversationId: string
  /** The agent the conversation was just assigned to. */
  agentId: string
}

/**
 * Fire the account's active `conversation_assigned` automations for a
 * conversation that just got a (new) assignee.
 *
 * Callers invoke this only after an update that actually changed
 * `assigned_agent_id` to a non-null agent. The row is re-read here and
 * the dispatch is skipped when the assignee has moved on since, so a
 * late call can't run automations for an assignment that no longer
 * stands.
 *
 * The automation engine's own `assign_conversation` step does NOT call
 * this: an automation triggered by an assignment that itself assigns
 * would re-trigger itself forever.
 *
 * Must never throw — callers run it after the response is sent.
 */
export async function fireConversationAssigned(
  input: ConversationAssignedInput,
): Promise<void> {
  try {
    const db = supabaseAdmin()
    const { data: conv, error } = await db
      .from('conversations')
      .select('contact_id, assigned_agent_id')
      .eq('id', input.conversationId)
      .eq('account_id', input.accountId)
      .maybeSingle()
    if (error) {
      console.error('[automations] assignment lookup failed:', error.message)
      return
    }
    if (!conv || conv.assigned_agent_id !== input.agentId) return

    await runAutomationsForTrigger({
      accountId: input.accountId,
      triggerType: 'conversation_assigned',
      contactId: (conv.contact_id as string | null) ?? null,
      context: {
        conversation_id: input.conversationId,
        agent_id: input.agentId,
      },
    })
  } catch (err) {
    console.error('[automations] conversation_assigned dispatch failed:', err)
  }
}
