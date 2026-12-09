/** Shape returned by the `sla_report` RPC (migration 072). */
export type SlaStatus = 'met' | 'breached' | 'pending';

export interface SlaAgentRow {
  userId: string;
  name: string | null;
  role: string;
  presence: 'online' | 'away' | null;
  lastSeenAt: string | null;
  open: number;
  firstResponses: number;
  avgFirstResponse: number | null;
  slaMet: number;
  replies: number;
  avgResponse: number | null;
  resolved: number;
  avgResolution: number | null;
}

export interface SlaSessionRow {
  conversationId: string;
  contactName: string | null;
  contactPhone: string | null;
  channel: string | null;
  assignedAgentId: string | null;
  startedAt: string;
  respondedAt: string | null;
  responderId: string | null;
  firstResponseMinutes: number | null;
  sla: SlaStatus;
  closedAt: string | null;
}

export interface SlaReport {
  targetMinutes: number;
  summary: {
    unassigned: number;
    assigned: number;
    resolved: number;
    sessions: number;
    avgFirstResponse: number | null;
    avgResponse: number | null;
    avgResolution: number | null;
    slaMet: number;
    slaBreached: number;
    slaPending: number;
  };
  agents: SlaAgentRow[];
  sessions: SlaSessionRow[];
}

/** Agents who are "online" by presence but silent for 5+ min read as away. */
const STALE_PRESENCE_MS = 5 * 60_000;

export function effectivePresence(
  presence: SlaAgentRow['presence'],
  lastSeenAt: string | null,
  now: number,
): 'online' | 'away' | 'offline' {
  if (!presence || !lastSeenAt) return 'offline';
  const age = now - new Date(lastSeenAt).getTime();
  if (!Number.isFinite(age) || age > 30 * 60_000) return 'offline';
  if (presence === 'online' && age <= STALE_PRESENCE_MS) return 'online';
  return 'away';
}

/**
 * Splits a duration in minutes into whole days / hours / minutes /
 * seconds so each locale can label the units itself.
 */
export function splitMinutes(minutes: number | null | undefined): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
} | null {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes < 0) {
    return null;
  }
  const totalSeconds = Math.round(minutes * 60);
  return {
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

/** Share of sessions answered within target, out of decided ones (met + breached). */
export function slaRate(met: number, breached: number): number | null {
  const decided = met + breached;
  if (!decided) return null;
  return Math.round((met / decided) * 1000) / 10;
}
