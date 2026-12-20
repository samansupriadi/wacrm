import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => null }));

import { runAssignment } from './auto-assign-runner';

type Row = Record<string, unknown>;

/** Minimal in-memory PostgREST-style client for the runner's queries. */
function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const preds: ((r: Row) => boolean)[] = [];
    let patch: Row | null = null;
    let limit = Infinity;
    let orderCol: string | null = null;
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => (preds.push((r) => r[c] === v), q),
      is: (c: string, v: unknown) => (preds.push((r) => (r[c] ?? null) === v), q),
      not: (c: string, _op: string, v: unknown) => (preds.push((r) => (r[c] ?? null) !== v), q),
      in: (c: string, vs: unknown[]) => (preds.push((r) => vs.includes(r[c])), q),
      gte: (c: string, v: string) => (preds.push((r) => typeof r[c] === 'string' && (r[c] as string) >= v), q),
      lte: (c: string, v: string) => (preds.push((r) => typeof r[c] === 'string' && (r[c] as string) <= v), q),
      or: () => (preds.push((r) => r.auto_assign_enabled === true || r.idle_reassign_minutes != null), q),
      order: (c: string) => ((orderCol = c), q),
      limit: (n: number) => ((limit = n), q),
      update: (p: Row) => ((patch = p), q),
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => void) => resolve({ data: rows(), error: null }),
    };
    const rows = () => {
      let out = (tables[table] ?? []).filter((r) => preds.every((p) => p(r)));
      if (orderCol) out = [...out].sort((a, b) => String(a[orderCol!]).localeCompare(String(b[orderCol!])));
      out = out.slice(0, limit);
      if (patch) for (const r of out) Object.assign(r, patch);
      return out;
    };
    return q;
  };
  return { from } as never;
}

const NOW = Date.parse('2026-12-09T10:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const ACC = 'acc-1';

function base() {
  return {
    accounts: [{ id: ACC, auto_assign_enabled: true, max_open_per_agent: 2, idle_reassign_minutes: 15 }],
    profiles: [
      { user_id: 'own', account_id: ACC, account_role: 'owner' },
      { user_id: 'a1', account_id: ACC, account_role: 'agent' },
      { user_id: 'a2', account_id: ACC, account_role: 'agent' },
      { user_id: 'v1', account_id: ACC, account_role: 'viewer' },
    ],
    member_presence: [
      { user_id: 'own', account_id: ACC, status: 'online', last_seen_at: ago(0) },
      { user_id: 'a1', account_id: ACC, status: 'online', last_seen_at: ago(1) },
      { user_id: 'a2', account_id: ACC, status: 'online', last_seen_at: ago(2) },
      { user_id: 'v1', account_id: ACC, status: 'online', last_seen_at: ago(1) },
    ],
    division_members: [] as Row[],
    ai_configs: [] as Row[],
    conversations: [] as Row[],
  };
}

const conv = (id: string, extra: Row): Row => ({
  id,
  account_id: ACC,
  status: 'open',
  assigned_agent_id: null,
  division_id: null,
  last_reply_at: null,
  auto_reassigned_at: null,
  ai_autoreply_disabled: false,
  ...extra,
});

describe('runAssignment', () => {
  it('spreads waiting conversations over online agents and respects the cap', async () => {
    const t = base();
    t.conversations = [
      conv('c1', { last_inbound_at: ago(30) }),
      conv('c2', { last_inbound_at: ago(20) }),
      conv('c3', { last_inbound_at: ago(10) }),
      conv('c4', { last_inbound_at: ago(9) }),
      conv('c5', { last_inbound_at: ago(8) }),
      conv('old', { last_inbound_at: ago(26 * 60) }),
      conv('answered', { last_inbound_at: ago(10), last_reply_at: ago(5) }),
    ];
    const res = await runAssignment(fakeDb(t), NOW);
    expect(res.assigned).toBe(4);
    const by = Object.fromEntries(t.conversations.map((c) => [c.id, c.assigned_agent_id]));
    expect([by.c1, by.c2, by.c3, by.c4].sort()).toEqual(['a1', 'a1', 'a2', 'a2']);
    expect(by.c5).toBeNull(); // both agents at the cap of 2
    expect(by.old).toBeNull();
    expect(by.answered).toBeNull();
    expect(Object.values(by)).not.toContain('v1');
    expect(Object.values(by)).not.toContain('own'); // owners/admins are never auto-picked
  });

  it('moves an unanswered conversation once, to another online agent', async () => {
    const t = base();
    t.accounts[0].auto_assign_enabled = false;
    t.conversations = [conv('c1', { assigned_agent_id: 'a1', last_inbound_at: ago(20) })];
    expect((await runAssignment(fakeDb(t), NOW)).reassigned).toBe(1);
    expect(t.conversations[0].assigned_agent_id).toBe('a2');
    expect(t.conversations[0].auto_reassigned_at).toBe(new Date(NOW).toISOString());
    // Same customer message: no second move.
    expect((await runAssignment(fakeDb(t), NOW + 60_000)).reassigned).toBe(0);
  });

  it('reports each assignment and reassignment to onAssigned', async () => {
    const t = base();
    t.conversations = [
      conv('new', { last_inbound_at: ago(10) }),
      conv('idle', { assigned_agent_id: 'a1', last_inbound_at: ago(20) }),
    ];
    const events: { conversationId: string; agentId: string }[] = [];
    const res = await runAssignment(fakeDb(t), NOW, (e) => {
      expect(e.accountId).toBe(ACC);
      events.push({ conversationId: e.conversationId, agentId: e.agentId });
    });
    expect(res).toEqual({ assigned: 1, reassigned: 1 });
    const by = Object.fromEntries(t.conversations.map((c) => [c.id, c.assigned_agent_id]));
    expect(events).toContainEqual({ conversationId: 'new', agentId: by.new });
    expect(events).toContainEqual({ conversationId: 'idle', agentId: 'a2' });
    expect(events).toHaveLength(2);
  });

  it('keeps sweeping when onAssigned throws', async () => {
    const t = base();
    t.conversations = [
      conv('c1', { last_inbound_at: ago(10) }),
      conv('c2', { last_inbound_at: ago(9) }),
    ];
    const res = await runAssignment(fakeDb(t), NOW, () => {
      throw new Error('boom');
    });
    expect(res.assigned).toBe(2);
  });

  it('skips conversations the AI bot is answering', async () => {
    const t = base();
    t.ai_configs = [{ account_id: ACC, is_active: true, auto_reply_enabled: true }];
    t.conversations = [
      conv('bot', { last_inbound_at: ago(5) }),
      conv('paused', { last_inbound_at: ago(5), ai_autoreply_disabled: true }),
    ];
    expect((await runAssignment(fakeDb(t), NOW)).assigned).toBe(1);
    expect(t.conversations.find((c) => c.id === 'bot')!.assigned_agent_id).toBeNull();
  });

  it('does nothing when no agent is online', async () => {
    const t = base();
    t.member_presence = [];
    t.conversations = [conv('c1', { last_inbound_at: ago(5) })];
    expect(await runAssignment(fakeDb(t), NOW)).toEqual({ assigned: 0, reassigned: 0 });
  });
});
