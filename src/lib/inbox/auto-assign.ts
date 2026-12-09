// ============================================================
// Auto-assign and idle reassignment (migration 079). Pure helpers;
// the cron runner in auto-assign-runner.ts does the I/O.
// ============================================================

/** Presence older than this counts as offline (matches the SLA report). */
export const ONLINE_WITHIN_MS = 5 * 60_000;
/** Only conversations whose customer wrote within the 24 h window. */
export const ASSIGN_WINDOW_MS = 24 * 60 * 60_000;

export interface AgentCandidate {
  userId: string;
  online: boolean;
  /** Open conversations currently assigned to this agent. */
  load: number;
  divisionIds: ReadonlySet<string>;
}

export function isOnline(
  status: string | null | undefined,
  lastSeenAt: string | null | undefined,
  now: number,
): boolean {
  if (status !== 'online' || !lastSeenAt) return false;
  const age = now - new Date(lastSeenAt).getTime();
  return Number.isFinite(age) && age <= ONLINE_WITHIN_MS;
}

/**
 * Online agent with the fewest open conversations, under the cap.
 * When the conversation's division has members, only they qualify
 * (an empty result then leaves the conversation unassigned rather than
 * routing it outside the division). Ties break on user id so a run is
 * deterministic.
 */
export function pickAgent(
  candidates: readonly AgentCandidate[],
  opts: { cap: number | null; divisionId?: string | null; exclude?: string | null },
): string | null {
  let pool = candidates;
  if (opts.divisionId && candidates.some((c) => c.divisionIds.has(opts.divisionId as string))) {
    pool = candidates.filter((c) => c.divisionIds.has(opts.divisionId as string));
  }
  const eligible = pool.filter(
    (c) => c.online && c.userId !== opts.exclude && (opts.cap === null || c.load < opts.cap),
  );
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => a.load - b.load || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
  return eligible[0].userId;
}

export interface AssignableConversation {
  last_inbound_at: string | null;
  last_reply_at: string | null;
  auto_reassigned_at?: string | null;
  /** When the current assignee got the conversation (migration 079 trigger). */
  assigned_at?: string | null;
}

function ms(v: string | null | undefined): number {
  return v ? new Date(v).getTime() : NaN;
}

/** Customer wrote within the window and nobody has replied since. */
export function awaitingReply(c: AssignableConversation, now: number): boolean {
  const inbound = ms(c.last_inbound_at);
  if (!Number.isFinite(inbound) || now - inbound > ASSIGN_WINDOW_MS) return false;
  const reply = ms(c.last_reply_at);
  return !Number.isFinite(reply) || reply < inbound;
}

/**
 * The assigned agent left the customer's last message unanswered for
 * `minutes` — counted from that message or from when they got the
 * conversation, whichever is later — and this message hasn't already
 * caused a reassignment.
 */
export function needsIdleReassign(c: AssignableConversation, minutes: number, now: number): boolean {
  if (!awaitingReply(c, now)) return false;
  const inbound = ms(c.last_inbound_at);
  const assigned = ms(c.assigned_at);
  const since = Number.isFinite(assigned) ? Math.max(inbound, assigned) : inbound;
  if (now - since < minutes * 60_000) return false;
  const moved = ms(c.auto_reassigned_at);
  return !Number.isFinite(moved) || moved < inbound;
}

/** Optional whole number in [min, max]; '' → null (off). undefined = invalid. */
export function parseOptionalInt(raw: string, min: number, max: number): number | null | undefined {
  const s = raw.trim();
  if (s === '') return null;
  if (!/^\d+$/.test(s)) return undefined;
  const n = Number(s);
  return n >= min && n <= max ? n : undefined;
}
