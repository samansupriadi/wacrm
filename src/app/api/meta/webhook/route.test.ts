import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ingest: vi.fn(),
  afterCbs: [] as (() => Promise<void>)[],
}));

vi.mock('next/server', async (orig) => {
  const actual = await orig<typeof import('next/server')>();
  return { ...actual, after: (cb: () => Promise<void>) => h.afterCbs.push(cb) };
});
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({}) }));
vi.mock('@/lib/meta-channels/ingest', () => ({ ingestMetaMessage: h.ingest }));

import { GET, POST } from './route';

const SECRET = 'app-secret';
const sign = (body: string) =>
  'sha256=' + createHmac('sha256', SECRET).update(body).digest('hex');

describe('/api/meta/webhook', () => {
  beforeEach(() => {
    process.env.META_APP_SECRET = SECRET;
    process.env.META_WEBHOOK_VERIFY_TOKEN = 'verify-me';
    h.ingest.mockReset().mockResolvedValue('stored');
    h.afterCbs.length = 0;
  });
  afterEach(() => {
    delete process.env.META_APP_SECRET;
    delete process.env.META_WEBHOOK_VERIFY_TOKEN;
  });

  it('answers the subscription challenge only with the right token', async () => {
    const ok = await GET(
      new Request(
        'https://x/api/meta/webhook?hub.mode=subscribe&hub.challenge=42&hub.verify_token=verify-me'
      )
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('42');
    const bad = await GET(
      new Request(
        'https://x/api/meta/webhook?hub.mode=subscribe&hub.challenge=42&hub.verify_token=nope'
      )
    );
    expect(bad.status).toBe(403);
  });

  it('rejects unsigned / wrongly signed deliveries', async () => {
    const body = JSON.stringify({ object: 'page', entry: [] });
    const res = await POST(
      new Request('https://x', {
        method: 'POST',
        body,
        headers: { 'x-hub-signature-256': 'sha256=00' },
      })
    );
    expect(res.status).toBe(401);
    expect(h.ingest).not.toHaveBeenCalled();
  });

  it('ingests each parsed message after acking', async () => {
    const body = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1784',
          messaging: [
            { sender: { id: 'ig1' }, message: { mid: 'a', text: 'hai' } },
          ],
        },
      ],
    });
    const res = await POST(
      new Request('https://x', {
        method: 'POST',
        body,
        headers: { 'x-hub-signature-256': sign(body) },
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, events: 1 });
    for (const cb of h.afterCbs) await cb();
    expect(h.ingest).toHaveBeenCalledTimes(1);
    expect(h.ingest.mock.calls[0][1]).toMatchObject({
      channel: 'instagram',
      senderId: 'ig1',
      text: 'hai',
    });
  });
});
