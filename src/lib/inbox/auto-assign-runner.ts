// ============================================================
// Inbox cron step (migration 079): auto-assign waiting conversations
// and move ones the assigned agent left unanswered. Every write is a
// conditional UPDATE on the values just read, so a concurrent manual
// assignment or a new message wins and the row is simply skipped.
// Conversations the AI bot is answering (bot on for the account and
// not paused for the conversation) are left alone.
// ============================================================

import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  ASSIGN_WINDOW_MS,
  awaitingReply,
  isOnline,
  needsIdleReassign,
  pickAgent,
  type AgentCandidate,
} from './auto-assign';

type Db = ReturnType<typeof supabaseAdmin>;

const SCAN_LIMIT = 200;
/** Automatic assignment only picks agents; owners/admins assign themselves. */
const AUTO_ROLES = ['agent'];
/** Automation "round robin" fallback when the account has no agents. */
const ANY_TEAM_ROLES = ['owner', 'admin', 'agent'];

export interface AssignmentResult {
  assigned: number;
  reassigned: number;
}

interface AccountRow {
  id: string;
  auto_assign_enabled: boolean;
  max_open_per_agent: number | null;
  idle_reassign_minutes: number | null;
}

/** A conversation the runner just gave to an agent. */
export interface AssignedEvent {
  accountId: string;
  conversationId: string;
  agentId: string;
}

/**
 * `onAssigned` runs after each successful (re)assignment — the cron
 * passes the `conversation_assigned` automation dispatch. Errors in it
 * are logged and never stop the sweep.
 */
export async function runAssignment(
  db: Db = supabaseAdmin(),
  now = Date.now(),
  onAssigned?: (event: AssignedEvent) => Promise<void> | void,
): Promise<AssignmentResult> {
  const result: AssignmentResult = { assigned: 0, reassigned: 0 };
  const { data: accounts, error } = await db
    .from('accounts')
    .select('id, auto_assign_enabled, max_open_per_agent, idle_reassign_minutes')
    .or('auto_assign_enabled.eq.true,idle_reassign_minutes.not.is.null');
  if (error) throw new Error(`assignment accounts: ${error.message}`);

  for (const account of (accounts ?? []) as AccountRow[]) {
    try {
      const r = await runForAccount(db, account, now, onAssigned);
      result.assigned += r.assigned;
      result.reassigned += r.reassigned;
    } catch (err) {
      console.error('[inbox cron] assignment failed:', account.id, err instanceof Error ? err.message : err);
    }
  }
  return result;
}

async function loadCandidates(
  db: Db,
  accountId: string,
  now: number,
  roles: string[] = AUTO_ROLES,
): Promise<AgentCandidate[]> {
  const [members, presence, divisions, open] = await Promise.all([
    db.from('profiles').select('user_id, account_role').eq('account_id', accountId).in('account_role', roles),
    db.from('member_presence').select('user_id, status, last_seen_at').eq('account_id', accountId),
    db.from('division_members').select('division_id, user_id').eq('account_id', accountId),
    db
      .from('conversations')
      .select('assigned_agent_id')
      .eq('account_id', accountId)
      .eq('status', 'open')
      .not('assigned_agent_id', 'is', null)
      .limit(20000),
  ]);
  for (const r of [members, presence, divisions, open]) {
    if (r.error) throw new Error(r.error.message);
  }
  const online = new Set(
    (presence.data ?? []).filter((p) => isOnline(p.status, p.last_seen_at, now)).map((p) => p.user_id as string),
  );
  const load = new Map<string, number>();
  for (const c of open.data ?? []) {
    const id = c.assigned_agent_id as string;
    load.set(id, (load.get(id) ?? 0) + 1);
  }
  const divs = new Map<string, Set<string>>();
  for (const d of divisions.data ?? []) {
    const set = divs.get(d.user_id as string) ?? new Set<string>();
    set.add(d.division_id as string);
    divs.set(d.user_id as string, set);
  }
  return (members.data ?? []).map((m) => ({
    userId: m.user_id as string,
    online: online.has(m.user_id as string),
    load: load.get(m.user_id as string) ?? 0,
    divisionIds: divs.get(m.user_id as string) ?? new Set<string>(),
  }));
}

async function botAnswering(db: Db, accountId: string): Promise<boolean> {
  const { data } = await db
    .from('ai_configs')
    .select('is_active, auto_reply_enabled')
    .eq('account_id', accountId)
    .maybeSingle();
  return Boolean(data?.is_active && data?.auto_reply_enabled);
}

function bump(candidates: AgentCandidate[], userId: string, delta: number) {
  const c = candidates.find((x) => x.userId === userId);
  if (c) c.load += delta;
}

async function runForAccount(
  db: Db,
  account: AccountRow,
  now: number,
  onAssigned?: (event: AssignedEvent) => Promise<void> | void,
): Promise<AssignmentResult> {
  const notify = async (conversationId: string, agentId: string) => {
    if (!onAssigned) return;
    try {
      await onAssigned({ accountId: account.id, conversationId, agentId });
    } catch (err) {
      console.error('[inbox cron] onAssigned failed:', conversationId, err instanceof Error ? err.message : err);
    }
  };
  const result: AssignmentResult = { assigned: 0, reassigned: 0 };
  const candidates = await loadCandidates(db, account.id, now);
  if (!candidates.some((c) => c.online)) return result;
  const cap = account.max_open_per_agent;
  const skipBotThreads = await botAnswering(db, account.id);
  const windowStart = new Date(now - ASSIGN_WINDOW_MS).toISOString();

  if (account.auto_assign_enabled) {
    let q = db
      .from('conversations')
      .select('id, division_id, last_inbound_at, last_reply_at')
      .eq('account_id', account.id)
      .eq('status', 'open')
      .is('assigned_agent_id', null)
      .gte('last_inbound_at', windowStart);
    if (skipBotThreads) q = q.eq('ai_autoreply_disabled', true);
    const { data: rows, error } = await q.order('last_inbound_at', { ascending: true }).limit(SCAN_LIMIT);
    if (error) throw new Error(error.message);
    for (const conv of rows ?? []) {
      if (!awaitingReply(conv, now)) continue;
      const agentId = pickAgent(candidates, { cap, divisionId: conv.division_id });
      if (!agentId) continue;
      const { data: done, error: updErr } = await db
        .from('conversations')
        .update({ assigned_agent_id: agentId })
        .eq('id', conv.id)
        .eq('account_id', account.id)
        .eq('status', 'open')
        .is('assigned_agent_id', null)
        .select('id');
      if (updErr) {
        console.error('[inbox cron] assign failed:', conv.id, updErr.message);
        continue;
      }
      if (done && done.length > 0) {
        bump(candidates, agentId, 1);
        result.assigned++;
        await notify(conv.id as string, agentId);
      }
    }
  }

  const minutes = account.idle_reassign_minutes;
  if (minutes) {
    const cutoff = new Date(now - minutes * 60_000).toISOString();
    let q = db
      .from('conversations')
      .select('id, division_id, assigned_agent_id, assigned_at, last_inbound_at, last_reply_at, auto_reassigned_at')
      .eq('account_id', account.id)
      .eq('status', 'open')
      .not('assigned_agent_id', 'is', null)
      .gte('last_inbound_at', windowStart)
      .lte('last_inbound_at', cutoff);
    if (skipBotThreads) q = q.eq('ai_autoreply_disabled', true);
    const { data: rows, error } = await q.order('last_inbound_at', { ascending: true }).limit(SCAN_LIMIT);
    if (error) throw new Error(error.message);
    for (const conv of rows ?? []) {
      if (!needsIdleReassign(conv, minutes, now)) continue;
      const from = conv.assigned_agent_id as string;
      const agentId = pickAgent(candidates, { cap, divisionId: conv.division_id, exclude: from });
      if (!agentId) continue;
      const { data: done, error: updErr } = await db
        .from('conversations')
        .update({ assigned_agent_id: agentId, auto_reassigned_at: new Date(now).toISOString() })
        .eq('id', conv.id)
        .eq('account_id', account.id)
        .eq('status', 'open')
        .eq('assigned_agent_id', from)
        .eq('last_inbound_at', conv.last_inbound_at as string)
        .select('id');
      if (updErr) {
        console.error('[inbox cron] reassign failed:', conv.id, updErr.message);
        continue;
      }
      if (done && done.length > 0) {
        bump(candidates, agentId, 1);
        bump(candidates, from, -1);
        result.reassigned++;
        await notify(conv.id as string, agentId);
      }
    }
  }
  return result;
}

/**
 * Agent for an automation's "assign conversation → round robin" step:
 * the least-loaded online agent under the account's cap, else the
 * least-loaded assignable member (an automation still expects an owner).
 */
export async function chooseAgentForAccount(
  db: Db,
  accountId: string,
  now = Date.now(),
): Promise<string | null> {
  let candidates = await loadCandidates(db, accountId, now);
  if (candidates.length === 0) candidates = await loadCandidates(db, accountId, now, ANY_TEAM_ROLES);
  const { data } = await db.from('accounts').select('max_open_per_agent').eq('id', accountId).maybeSingle();
  const cap = (data?.max_open_per_agent as number | null | undefined) ?? null;
  return (
    pickAgent(candidates, { cap }) ??
    pickAgent(candidates.map((c) => ({ ...c, online: true })), { cap: null })
  );
}
