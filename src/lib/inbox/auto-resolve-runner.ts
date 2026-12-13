// ============================================================
// Inbox cron (GET /api/inbox/cron, every minute):
//   1. close idle conversations for accounts with auto-resolve on;
//   2. send the CSAT rating list for recent closes (any cause) while
//      the 24 h customer-service window is still open;
//   3. auto-assign / idle-reassign (auto-assign-runner.ts, migration 079).
// Both steps are idempotent: the close is a guarded per-row UPDATE and
// a survey is claimed by INSERT on UNIQUE (conversation_id, closed_at)
// before anything is sent.
// ============================================================

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { engineSendInteractiveList } from '@/lib/flows/meta-send';
import { getT } from '@/lib/i18n/translate';
import {
  CSAT_SCORES,
  CSAT_SEND_WITHIN_MS,
  csatReplyId,
  isIdle,
  serviceWindowOpen,
} from './csat';
import { runAssignment } from './auto-assign-runner';
import { fireConversationAssigned } from '@/lib/automations/assignment-trigger';

type Db = ReturnType<typeof supabaseAdmin>;

const SCAN_LIMIT = 500;

export interface InboxCronResult {
  resolved: number;
  surveysSent: number;
  surveysFailed: number;
  assigned: number;
  reassigned: number;
}

export async function runInboxCron(db: Db = supabaseAdmin(), now = Date.now()): Promise<InboxCronResult> {
  const idleClosed = await autoResolveIdle(db, now);
  const surveys = await sendPendingSurveys(db, now, idleClosed);
  // Assignment failures are logged per account and never fail the cron.
  const assignment = await runAssignment(db, now, fireConversationAssigned).catch((err) => {
    console.error('[inbox cron] assignment step failed:', err instanceof Error ? err.message : err);
    return { assigned: 0, reassigned: 0 };
  });
  return { resolved: idleClosed.size, ...surveys, ...assignment };
}

async function autoResolveIdle(db: Db, now: number): Promise<Set<string>> {
  const closed = new Set<string>();
  const { data: accounts, error } = await db
    .from('accounts')
    .select('id, auto_resolve_idle_minutes')
    .eq('auto_resolve_enabled', true);
  if (error) throw new Error(`auto-resolve accounts: ${error.message}`);

  for (const account of accounts ?? []) {
    const idleMinutes = Number(account.auto_resolve_idle_minutes) || 1440;
    const cutoff = new Date(now - idleMinutes * 60_000).toISOString();
    const { data: rows, error: scanErr } = await db
      .from('conversations')
      .select('id, status, last_reply_at, last_inbound_at')
      .eq('account_id', account.id)
      .neq('status', 'closed')
      .lte('last_reply_at', cutoff)
      .order('last_reply_at', { ascending: true })
      .limit(SCAN_LIMIT);
    if (scanErr) {
      console.error('[inbox cron] idle scan failed:', account.id, scanErr.message);
      continue;
    }
    for (const conv of rows ?? []) {
      if (!isIdle(conv, idleMinutes, now)) continue;
      // Guard on the values we read: a customer message landing in
      // between moves last_inbound_at and the UPDATE matches nothing.
      let update = db
        .from('conversations')
        .update({ status: 'closed' })
        .eq('id', conv.id)
        .eq('account_id', account.id)
        .neq('status', 'closed')
        .eq('last_reply_at', conv.last_reply_at as string);
      update = conv.last_inbound_at
        ? update.eq('last_inbound_at', conv.last_inbound_at)
        : update.is('last_inbound_at', null);
      const { data: done, error: updErr } = await update.select('id');
      if (updErr) {
        console.error('[inbox cron] close failed:', conv.id, updErr.message);
        continue;
      }
      if (done && done.length > 0) closed.add(conv.id);
    }
  }
  return closed;
}

async function sendPendingSurveys(
  db: Db,
  now: number,
  idleClosed: Set<string>,
): Promise<{ surveysSent: number; surveysFailed: number }> {
  let surveysSent = 0;
  let surveysFailed = 0;
  const { data: accounts, error } = await db
    .from('accounts')
    .select('id, csat_question')
    .eq('csat_enabled', true);
  if (error) throw new Error(`csat accounts: ${error.message}`);

  const t = getT('Csat');
  const since = new Date(now - CSAT_SEND_WITHIN_MS).toISOString();

  for (const account of accounts ?? []) {
    const { data: config } = await db
      .from('whatsapp_config')
      .select('user_id')
      .eq('account_id', account.id)
      .maybeSingle();
    if (!config?.user_id) continue;

    const { data: rows, error: scanErr } = await db
      .from('conversations')
      .select('id, contact_id, assigned_agent_id, closed_at, last_inbound_at, channel')
      .eq('account_id', account.id)
      .eq('status', 'closed')
      .gte('closed_at', since)
      .limit(SCAN_LIMIT);
    if (scanErr) {
      console.error('[inbox cron] csat scan failed:', account.id, scanErr.message);
      continue;
    }
    const eligible = (rows ?? []).filter(
      (c) =>
        c.closed_at &&
        c.contact_id &&
        (c.channel ?? 'whatsapp') === 'whatsapp' &&
        serviceWindowOpen(c.last_inbound_at, now),
    );
    if (eligible.length === 0) continue;

    // Claim: only rows this run inserted come back.
    const { data: claimed, error: claimErr } = await db
      .from('csat_surveys')
      .upsert(
        eligible.map((c) => ({
          account_id: account.id,
          conversation_id: c.id,
          contact_id: c.contact_id,
          agent_id: c.assigned_agent_id,
          closed_at: c.closed_at,
          auto_resolved: idleClosed.has(c.id),
        })),
        { onConflict: 'conversation_id,closed_at', ignoreDuplicates: true },
      )
      .select('id, conversation_id, contact_id');
    if (claimErr) {
      console.error('[inbox cron] csat claim failed:', account.id, claimErr.message);
      continue;
    }

    for (const survey of claimed ?? []) {
      try {
        await engineSendInteractiveList({
          accountId: account.id,
          userId: config.user_id,
          conversationId: survey.conversation_id,
          contactId: survey.contact_id as string,
          bodyText: (account.csat_question as string | null)?.trim() || t('question'),
          buttonLabel: t('button'),
          sections: [
            {
              title: t('section'),
              rows: CSAT_SCORES.map((score) => ({
                id: csatReplyId(survey.id, score),
                title: t(`score${score}`),
              })),
            },
          ],
        });
        await db.from('csat_surveys').update({ sent_at: new Date().toISOString() }).eq('id', survey.id);
        surveysSent += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await db
          .from('csat_surveys')
          .update({ send_error: message.slice(0, 500) })
          .eq('id', survey.id);
        surveysFailed += 1;
      }
    }
  }
  return { surveysSent, surveysFailed };
}

/**
 * Webhook side: records the customer's rating once (a repeated or
 * stale tap leaves the first score in place).
 */
export async function captureCsatReply(
  db: Db,
  args: { accountId: string; conversationId: string; surveyId: string; score: number },
): Promise<void> {
  const { error } = await db
    .from('csat_surveys')
    .update({ score: args.score, responded_at: new Date().toISOString() })
    .eq('id', args.surveyId)
    .eq('account_id', args.accountId)
    .eq('conversation_id', args.conversationId)
    .is('score', null);
  if (error) console.error('[csat] capture failed:', args.surveyId, error.message);
}
