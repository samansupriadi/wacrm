import { describe, expect, it } from "vitest";
import type { Conversation } from "@/types";
import {
  applyInboxFilter,
  isAwaitingReply,
  isWindowClosing,
  latestTimestamp,
  needsTemplateFollowUp,
  sessionWindow,
  splitDuration,
  parseInboxFilter,
} from "./inbox-filters";

const NOW = Date.parse("2026-10-16T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function conv(id: string, patch: Partial<Conversation> = {}): Conversation {
  return {
    id,
    user_id: "u",
    contact_id: `c-${id}`,
    status: "open",
    unread_count: 0,
    created_at: ago(2000),
    updated_at: ago(1),
    ...patch,
  };
}

describe("parseInboxFilter", () => {
  it("accepts every known filter and falls back to all", () => {
    expect(parseInboxFilter("waiting")).toBe("waiting");
    expect(parseInboxFilter("expiring")).toBe("expiring");
    expect(parseInboxFilter("expired")).toBe("expired");
    expect(parseInboxFilter("bogus")).toBe("all");
    expect(parseInboxFilter(null)).toBe("all");
  });
});

describe("isAwaitingReply", () => {
  it("is true when the customer spoke last", () => {
    expect(isAwaitingReply(conv("a", { last_inbound_at: ago(10) }))).toBe(true);
    expect(isAwaitingReply(conv("b", { last_inbound_at: ago(10), last_reply_at: ago(20) }))).toBe(true);
  });

  it("is false once someone replied, or the chat is closed", () => {
    expect(isAwaitingReply(conv("a", { last_inbound_at: ago(20), last_reply_at: ago(10) }))).toBe(false);
    expect(isAwaitingReply(conv("b", { status: "closed", last_inbound_at: ago(10) }))).toBe(false);
    expect(isAwaitingReply(conv("c"))).toBe(false);
  });

  it("does not use unread_count, which resets when anyone opens the chat", () => {
    expect(isAwaitingReply(conv("a", { unread_count: 3 }))).toBe(false);
    expect(isAwaitingReply(conv("b", { unread_count: 0, last_inbound_at: ago(5) }))).toBe(true);
  });
});

describe("isWindowClosing", () => {
  it("flags waiting chats whose 24 h window ends within 2 h", () => {
    expect(isWindowClosing(conv("a", { last_inbound_at: ago(23 * 60) }), NOW)).toBe(true);
    expect(isWindowClosing(conv("b", { last_inbound_at: ago(20 * 60) }), NOW)).toBe(false);
    expect(isWindowClosing(conv("c", { last_inbound_at: ago(25 * 60) }), NOW)).toBe(false);
  });

  it("ignores chats that already got a reply", () => {
    expect(
      isWindowClosing(conv("a", { last_inbound_at: ago(23 * 60), last_reply_at: ago(60) }), NOW),
    ).toBe(false);
  });
});

describe("applyInboxFilter", () => {
  const list = [
    conv("recent", { last_inbound_at: ago(5) }),
    conv("old", { last_inbound_at: ago(90), assigned_agent_id: "agent-1" }),
    conv("answered", { last_inbound_at: ago(60), last_reply_at: ago(30) }),
    conv("pending", { status: "pending", assigned_agent_id: "agent-1" }),
    conv("unread", { unread_count: 2, assigned_agent_id: "agent-1" }),
  ];

  it("lists waiting chats oldest first", () => {
    expect(applyInboxFilter(list, "waiting", NOW).map((c) => c.id)).toEqual(["old", "recent"]);
  });

  it("lists open chats nobody is assigned to", () => {
    expect(applyInboxFilter(list, "unassigned", NOW).map((c) => c.id)).toEqual(["recent", "answered"]);
  });

  it("keeps the existing unread and status filters", () => {
    expect(applyInboxFilter(list, "unread", NOW).map((c) => c.id)).toEqual(["unread"]);
    expect(applyInboxFilter(list, "pending", NOW).map((c) => c.id)).toEqual(["pending"]);
    expect(applyInboxFilter(list, "all", NOW)).toBe(list);
  });

  it("does not reorder the caller's array", () => {
    const before = list.map((c) => c.id);
    applyInboxFilter(list, "waiting", NOW);
    expect(list.map((c) => c.id)).toEqual(before);
  });
});

describe("sessionWindow", () => {
  it("is open with more than 2 h left", () => {
    const w = sessionWindow(ago(10 * 60), NOW);
    expect(w.state).toBe("open");
    expect(w.msLeft).toBe(14 * 60 * 60_000);
    expect(w.closesAt).toBe(NOW + 14 * 60 * 60_000);
  });

  it("is expiring in the last 2 h, inclusive", () => {
    expect(sessionWindow(ago(22 * 60), NOW).state).toBe("expiring");
    expect(sessionWindow(ago(23 * 60 + 59), NOW).state).toBe("expiring");
    expect(sessionWindow(ago(22 * 60 - 1), NOW).state).toBe("open");
  });

  it("is expired at exactly 24 h and beyond", () => {
    expect(sessionWindow(ago(24 * 60), NOW)).toMatchObject({ state: "expired", msLeft: 0 });
    expect(sessionWindow(ago(30 * 60), NOW).state).toBe("expired");
  });

  it("treats a missing or invalid timestamp as expired with no close time", () => {
    expect(sessionWindow(null, NOW)).toEqual({ state: "expired", closesAt: null, msLeft: 0 });
    expect(sessionWindow(undefined, NOW).closesAt).toBeNull();
    expect(sessionWindow("not-a-date", NOW).state).toBe("expired");
  });
});

describe("latestTimestamp", () => {
  it("picks the latest valid value", () => {
    expect(latestTimestamp(ago(30), ago(10), null)).toBe(ago(10));
    expect(latestTimestamp(undefined, ago(5))).toBe(ago(5));
  });

  it("compares instants, not strings, and returns null when empty", () => {
    expect(latestTimestamp("2026-10-16T12:00:00+07:00", "2026-10-16T06:00:00Z")).toBe(
      "2026-10-16T06:00:00Z",
    );
    expect(latestTimestamp(null, undefined, "bad")).toBeNull();
  });
});

describe("splitDuration", () => {
  it("splits into whole hours and leftover minutes", () => {
    expect(splitDuration(80 * 60_000 + 59_000)).toEqual({ hours: 1, minutes: 20 });
    expect(splitDuration(0)).toEqual({ hours: 0, minutes: 0 });
    expect(splitDuration(-5)).toEqual({ hours: 0, minutes: 0 });
  });
});

describe("needsTemplateFollowUp", () => {
  it("flags open chats whose customer window has closed", () => {
    expect(needsTemplateFollowUp(conv("a", { last_inbound_at: ago(25 * 60) }), NOW)).toBe(true);
    expect(
      needsTemplateFollowUp(conv("b", { last_inbound_at: ago(25 * 60), last_reply_at: ago(60) }), NOW),
    ).toBe(true);
  });

  it("skips live windows, closed chats, and chats the customer never wrote in", () => {
    expect(needsTemplateFollowUp(conv("a", { last_inbound_at: ago(60) }), NOW)).toBe(false);
    expect(
      needsTemplateFollowUp(conv("b", { status: "closed", last_inbound_at: ago(30 * 60) }), NOW),
    ).toBe(false);
    expect(needsTemplateFollowUp(conv("c"), NOW)).toBe(false);
  });

  it("backs the expired filter, newest inbound first", () => {
    const list = [
      conv("older", { last_inbound_at: ago(48 * 60) }),
      conv("live", { last_inbound_at: ago(60) }),
      conv("newer", { last_inbound_at: ago(26 * 60) }),
    ];
    expect(applyInboxFilter(list, "expired", NOW).map((c) => c.id)).toEqual(["newer", "older"]);
  });
});
