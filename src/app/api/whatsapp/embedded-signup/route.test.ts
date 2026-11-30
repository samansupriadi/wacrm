import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  saveConfig: vi.fn(),
  requireRole: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: h.requireRole,
  toErrorResponse: (err: unknown) =>
    new Response(JSON.stringify({ error: String(err) }), { status: 500 }),
}));
vi.mock('../config/route', () => ({ POST: h.saveConfig }));

import { POST } from './route';
import {
  generateRegistrationPin,
  isMetaId,
} from '@/lib/whatsapp/embedded-signup';

const ENV = {
  NEXT_PUBLIC_META_APP_ID: '1234567890',
  NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID: '987654321',
  META_APP_SECRET: 'app-secret, other-secret',
};

function req(body: unknown) {
  return new Request('https://crm.example.com/api/whatsapp/embedded-signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const GOOD = {
  code: 'AQBcode',
  phone_number_id: '10987654321',
  waba_id: '20987654321',
};

describe('POST /api/whatsapp/embedded-signup', () => {
  const fetchMock = vi.fn();
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = {};
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    h.requireRole.mockResolvedValue({
      userId: `u-${Math.random()}`,
      accountId: 'acc',
    });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    h.saveConfig.mockReset();
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    vi.unstubAllGlobals();
  });

  it('503s when Embedded Signup is not configured', async () => {
    delete process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID;
    const res = await POST(req(GOOD));
    expect(res.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('400s on missing code or malformed ids', async () => {
    expect((await POST(req({ ...GOOD, code: '' }))).status).toBe(400);
    expect(
      (await POST(req({ ...GOOD, phone_number_id: '+62812' }))).status
    ).toBe(400);
    expect((await POST(req({ ...GOOD, waba_id: undefined }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exchanges the code with the first app secret and saves through the config route', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'EAAG-token' }), {
        status: 200,
      })
    );
    h.saveConfig.mockResolvedValue(
      new Response(
        JSON.stringify({ success: true, saved: true, registered: true }),
        { status: 200 }
      )
    );

    const res = await POST(req(GOOD));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { registered: boolean; pin?: string };
    expect(body.registered).toBe(true);
    expect(body.pin).toMatch(/^\d{6}$/);

    const exchangeUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(exchangeUrl.pathname).toMatch(/\/oauth\/access_token$/);
    expect(exchangeUrl.searchParams.get('client_id')).toBe('1234567890');
    expect(exchangeUrl.searchParams.get('client_secret')).toBe('app-secret');
    expect(exchangeUrl.searchParams.get('code')).toBe('AQBcode');

    const forwarded = (await (
      h.saveConfig.mock.calls[0][0] as Request
    ).json()) as Record<string, string>;
    expect(forwarded).toEqual({
      phone_number_id: GOOD.phone_number_id,
      waba_id: GOOD.waba_id,
      access_token: 'EAAG-token',
      pin: body.pin,
    });
  });

  it('does not return the PIN when registration did not happen', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ access_token: 't' }), { status: 200 })
    );
    h.saveConfig.mockResolvedValue(
      new Response(
        JSON.stringify({ success: false, saved: true, registered: false }),
        { status: 200 }
      )
    );
    const body = (await (await POST(req(GOOD))).json()) as { pin?: string };
    expect(body.pin).toBeUndefined();
  });

  it('502s when Meta rejects the code and saves nothing', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Invalid code' } }), {
        status: 400,
      })
    );
    const res = await POST(req(GOOD));
    expect(res.status).toBe(502);
    expect(h.saveConfig).not.toHaveBeenCalled();
  });

  it('passes config-route errors through with their status', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ access_token: 't' }), { status: 200 })
    );
    h.saveConfig.mockResolvedValue(
      new Response(JSON.stringify({ error: 'linked elsewhere' }), {
        status: 409,
      })
    );
    const res = await POST(req(GOOD));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(
      'linked elsewhere'
    );
  });
});

describe('embedded-signup helpers', () => {
  it('generates 6-digit PINs', () => {
    for (let i = 0; i < 50; i++)
      expect(generateRegistrationPin()).toMatch(/^\d{6}$/);
  });
  it('validates Meta ids', () => {
    expect(isMetaId('109876543210')).toBe(true);
    expect(isMetaId('+62812')).toBe(false);
    expect(isMetaId(123)).toBe(false);
  });
});
