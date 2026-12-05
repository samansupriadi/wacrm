import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock('@/lib/billing/platform-admin', () => ({
  requirePlatformAdmin: h.admin,
}));
vi.mock('@/lib/auth/account', () => ({
  toErrorResponse: () =>
    new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }),
}));
vi.mock('@/lib/flows/admin-client', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['from', 'select', 'eq', 'in', 'order'])
    chain[m] = () => chain;
  chain.limit = async () => ({ data: [] });
  chain.then = (res: (v: unknown) => unknown) => res({ count: 0 });
  return { supabaseAdmin: () => chain };
});

import { GET } from './route';

const ENV = [
  'NEXT_PUBLIC_SITE_URL',
  'META_APP_SECRET',
  'META_WEBHOOK_VERIFY_TOKEN',
  'NEXT_PUBLIC_META_APP_ID',
];
let saved: Record<string, string | undefined> = {};

describe('GET /api/admin/meta-setup', () => {
  beforeEach(() => {
    saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
    for (const k of ENV) delete process.env[k];
    h.admin.mockReset().mockResolvedValue({ userId: 'u', email: 'ops@x.com' });
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('derives every value to paste into Meta from the site URL', async () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://wa.example.org/';
    process.env.META_WEBHOOK_VERIFY_TOKEN = 'vt-123';
    process.env.META_APP_SECRET = 'isi-nanti'; // placeholder counts as missing
    const body = await (
      await GET(new Request('https://internal/api/admin/meta-setup'))
    ).json();
    expect(body.values).toMatchObject({
      appDomain: 'wa.example.org',
      whatsappWebhook: 'https://wa.example.org/api/whatsapp/webhook',
      metaWebhook: 'https://wa.example.org/api/meta/webhook',
      dataDeletionUrl: 'https://wa.example.org/privacy#hapus-data',
      verifyToken: 'vt-123',
    });
    expect(body.checks).toMatchObject({
      appSecret: false,
      verifyToken: true,
      appId: false,
      siteUrl: true,
    });
    expect(body).not.toHaveProperty('values.appSecret');
  });

  it('is platform-admin only', async () => {
    h.admin.mockRejectedValue(new Error('forbidden'));
    const res = await GET(new Request('https://internal/api/admin/meta-setup'));
    expect(res.status).toBe(403);
  });
});
