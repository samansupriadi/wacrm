import { describe, expect, it } from 'vitest';
import { awaitingReply, isOnline, needsIdleReassign, parseOptionalInt, pickAgent, type AgentCandidate } from './auto-assign';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const agent = (userId: string, load: number, online = true, divisions: string[] = []): AgentCandidate => ({
  userId,
  load,
  online,
  divisionIds: new Set(divisions),
});

describe('isOnline', () => {
  it('needs online status seen within 5 minutes', () => {
    expect(isOnline('online', ago(4), NOW)).toBe(true);
    expect(isOnline('online', ago(6), NOW)).toBe(false);
    expect(isOnline('away', ago(1), NOW)).toBe(false);
    expect(isOnline(null, null, NOW)).toBe(false);
  });
});

describe('pickAgent', () => {
  const agents = [agent('b', 2), agent('a', 2), agent('c', 0, false), agent('d', 5)];
  it('picks the least loaded online agent, ties by id', () => {
    expect(pickAgent(agents, { cap: null })).toBe('a');
  });
  it('respects the cap and the excluded agent', () => {
    expect(pickAgent(agents, { cap: 2 })).toBe(null);
    expect(pickAgent(agents, { cap: null, exclude: 'a' })).toBe('b');
  });
  it('keeps a conversation inside its division when the division has members', () => {
    const team = [agent('a', 0), agent('x', 3, true, ['div']), agent('y', 1, false, ['div'])];
    expect(pickAgent(team, { cap: null, divisionId: 'div' })).toBe('x');
    expect(pickAgent(team, { cap: 3, divisionId: 'div' })).toBe(null);
    expect(pickAgent(team, { cap: null, divisionId: 'empty-div' })).toBe('a');
  });
});

describe('awaitingReply / needsIdleReassign', () => {
  it('only counts unanswered messages within 24 h', () => {
    expect(awaitingReply({ last_inbound_at: ago(10), last_reply_at: null }, NOW)).toBe(true);
    expect(awaitingReply({ last_inbound_at: ago(10), last_reply_at: ago(5) }, NOW)).toBe(false);
    expect(awaitingReply({ last_inbound_at: ago(25 * 60), last_reply_at: null }, NOW)).toBe(false);
    expect(awaitingReply({ last_inbound_at: null, last_reply_at: null }, NOW)).toBe(false);
  });
  it('reassigns once per customer message after the idle time', () => {
    const c = { last_inbound_at: ago(20), last_reply_at: ago(60) };
    expect(needsIdleReassign(c, 15, NOW)).toBe(true);
    expect(needsIdleReassign(c, 30, NOW)).toBe(false);
    expect(needsIdleReassign({ ...c, auto_reassigned_at: ago(5) }, 15, NOW)).toBe(false);
    expect(needsIdleReassign({ ...c, auto_reassigned_at: ago(30) }, 15, NOW)).toBe(true);
  });
  it('starts the idle clock at the assignment when that is later', () => {
    const c = { last_inbound_at: ago(40), last_reply_at: null };
    expect(needsIdleReassign({ ...c, assigned_at: ago(1) }, 15, NOW)).toBe(false);
    expect(needsIdleReassign({ ...c, assigned_at: ago(20) }, 15, NOW)).toBe(true);
    expect(needsIdleReassign({ ...c, assigned_at: ago(60) }, 15, NOW)).toBe(true);
  });
});

describe('parseOptionalInt', () => {
  it('accepts blank as off and bounded integers', () => {
    expect(parseOptionalInt(' ', 5, 1440)).toBe(null);
    expect(parseOptionalInt('15', 5, 1440)).toBe(15);
    expect(parseOptionalInt('4', 5, 1440)).toBe(undefined);
    expect(parseOptionalInt('1.5', 1, 10)).toBe(undefined);
  });
});
