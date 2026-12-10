// ============================================================
// Idle auto-resolve + CSAT survey helpers (migration 073).
// Pure functions here; the cron runner lives in auto-resolve-runner.ts.
// ============================================================

export const CSAT_SCORES = [5, 4, 3, 2, 1] as const;
export type CsatScore = (typeof CSAT_SCORES)[number];

/** Meta closes the free-form window 24 h after the customer's last message. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60_000;
/** Margin so a survey is never sent seconds before the window shuts. */
const WINDOW_MARGIN_MS = 10 * 60_000;
/** Closes older than this no longer get a survey. */
export const CSAT_SEND_WITHIN_MS = 60 * 60_000;

const REPLY_ID = /^csat:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([1-5])$/i;

export function csatReplyId(surveyId: string, score: CsatScore): string {
  return `csat:${surveyId}:${score}`;
}

/** Parses a list-row id tapped by the customer; null if it is not a CSAT reply. */
export function parseCsatReply(
  replyId: string | null | undefined,
): { surveyId: string; score: CsatScore } | null {
  const match = REPLY_ID.exec(replyId ?? '');
  if (!match) return null;
  return { surveyId: match[1].toLowerCase(), score: Number(match[2]) as CsatScore };
}

export interface IdleCandidate {
  status: string;
  last_reply_at: string | null;
  last_inbound_at: string | null;
}

/**
 * Idle = the business answered last and the customer has been quiet
 * for `idleMinutes` since that answer. A conversation the customer
 * spoke last in is waiting on us, never idle.
 */
export function isIdle(conv: IdleCandidate, idleMinutes: number, now: number): boolean {
  if (conv.status === 'closed' || !conv.last_reply_at) return false;
  const reply = Date.parse(conv.last_reply_at);
  if (!Number.isFinite(reply)) return false;
  if (conv.last_inbound_at) {
    const inbound = Date.parse(conv.last_inbound_at);
    if (Number.isFinite(inbound) && inbound > reply) return false;
  }
  return now - reply >= idleMinutes * 60_000;
}

/** Whether a free-form (non-template) message can still be sent. */
export function serviceWindowOpen(lastInboundAt: string | null, now: number): boolean {
  if (!lastInboundAt) return false;
  const inbound = Date.parse(lastInboundAt);
  return Number.isFinite(inbound) && now - inbound < SERVICE_WINDOW_MS - WINDOW_MARGIN_MS;
}

/** Valid idle threshold: 15 min … 7 days (DB CHECK in migration 073). */
export function parseIdleMinutes(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  return value >= 15 && value <= 10080 ? value : null;
}

export interface CsatDistribution {
  responses: number;
  average: number | null;
  /** Share of 4–5 scores, 0–100 with one decimal. */
  satisfied: number | null;
  counts: Record<CsatScore, number>;
}

export function summarizeScores(scores: readonly (number | null)[]): CsatDistribution {
  const counts: Record<CsatScore, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let sum = 0;
  for (const s of scores) {
    if (s === null || !Number.isInteger(s) || s < 1 || s > 5) continue;
    counts[s as CsatScore] += 1;
    total += 1;
    sum += s;
  }
  return {
    responses: total,
    average: total ? Math.round((sum / total) * 100) / 100 : null,
    satisfied: total ? Math.round(((counts[4] + counts[5]) / total) * 1000) / 10 : null,
    counts,
  };
}
