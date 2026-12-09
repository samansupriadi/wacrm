import type { Conversation, ConversationStatus } from "@/types";

export const INBOX_FILTERS = [
  "all",
  "unread",
  "waiting",
  "unassigned",
  "expiring",
  "expired",
  "open",
  "pending",
  "closed",
] as const;

export type InboxFilter = (typeof INBOX_FILTERS)[number];

const WINDOW_MS = 24 * 60 * 60 * 1000;
const EXPIRING_WITHIN_MS = 2 * 60 * 60 * 1000;

export function parseInboxFilter(raw: string | null | undefined): InboxFilter {
  return (INBOX_FILTERS as readonly string[]).includes(raw ?? "")
    ? (raw as InboxFilter)
    : "all";
}

export function isAwaitingReply(c: Conversation): boolean {
  if (c.status === "closed" || !c.last_inbound_at) return false;
  if (!c.last_reply_at) return true;
  return new Date(c.last_reply_at).getTime() < new Date(c.last_inbound_at).getTime();
}

export function isWindowClosing(c: Conversation, now: number): boolean {
  if (!isAwaitingReply(c) || !c.last_inbound_at) return false;
  const closesAt = new Date(c.last_inbound_at).getTime() + WINDOW_MS;
  return closesAt > now && closesAt - now <= EXPIRING_WITHIN_MS;
}

/**
 * State of the 24-hour customer-service window that WhatsApp, Instagram and
 * Messenger allow for free-form replies, counted from the customer's last
 * message. Outside it only approved templates (WhatsApp) can be sent.
 *  - `open`     — more than 2 h left
 *  - `expiring` — 2 h or less left
 *  - `expired`  — closed, or the customer never wrote at all
 */
export type SessionState = "open" | "expiring" | "expired";

export interface SessionWindow {
  state: SessionState;
  /** Epoch ms the window closes / closed; null when there was no inbound. */
  closesAt: number | null;
  /** Milliseconds left (0 once expired). */
  msLeft: number;
}

export function sessionWindow(
  lastInboundAt: string | null | undefined,
  now: number,
): SessionWindow {
  const inbound = lastInboundAt ? new Date(lastInboundAt).getTime() : NaN;
  if (!Number.isFinite(inbound)) return { state: "expired", closesAt: null, msLeft: 0 };
  const closesAt = inbound + WINDOW_MS;
  const msLeft = Math.max(0, closesAt - now);
  const state: SessionState =
    msLeft === 0 ? "expired" : msLeft <= EXPIRING_WITHIN_MS ? "expiring" : "open";
  return { state, closesAt, msLeft };
}

/** Latest of several inbound timestamps (ISO strings); null when none. */
export function latestTimestamp(...values: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const v of values) {
    if (!v) continue;
    const ms = new Date(v).getTime();
    if (Number.isFinite(ms) && ms > bestMs) {
      best = v;
      bestMs = ms;
    }
  }
  return best;
}

/**
 * Open chats where the customer did write but the 24 h window has closed —
 * they can only be followed up with a template.
 */
export function needsTemplateFollowUp(c: Conversation, now: number): boolean {
  if (c.status === "closed" || !c.last_inbound_at) return false;
  return sessionWindow(c.last_inbound_at, now).state === "expired";
}

/** Whole hours and leftover minutes, for "1j 20m"-style labels. */
export function splitDuration(ms: number): { hours: number; minutes: number } {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
}

function byOldestInbound(a: Conversation, b: Conversation): number {
  return (a.last_inbound_at ?? "").localeCompare(b.last_inbound_at ?? "");
}

function byNewestInbound(a: Conversation, b: Conversation): number {
  return byOldestInbound(b, a);
}

export function applyInboxFilter(
  conversations: Conversation[],
  filter: InboxFilter,
  now: number,
): Conversation[] {
  switch (filter) {
    case "all":
      return conversations;
    case "unread":
      return conversations.filter((c) => c.unread_count > 0);
    case "waiting":
      return conversations.filter(isAwaitingReply).sort(byOldestInbound);
    case "expiring":
      return conversations.filter((c) => isWindowClosing(c, now)).sort(byOldestInbound);
    case "expired":
      return conversations
        .filter((c) => needsTemplateFollowUp(c, now))
        .sort(byNewestInbound);
    case "unassigned":
      return conversations.filter((c) => c.status === "open" && !c.assigned_agent_id);
    default:
      return conversations.filter((c) => c.status === (filter as ConversationStatus));
  }
}
