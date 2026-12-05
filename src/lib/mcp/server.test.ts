import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/billing/server', () => ({ isAccountSuspended: vi.fn() }));
vi.mock('@/lib/social/service', () => ({
  claimPost: vi.fn(),
  runPost: vi.fn(),
}));

import type { ApiKeyContext } from '@/lib/auth/api-context';

import { handleRpc, RPC, SUPPORTED_PROTOCOLS } from './server';

const ctx = (scopes: string[]) =>
  ({
    authType: 'api_key',
    supabase: {} as never,
    accountId: 'acc',
    keyId: 'k',
    scopes,
    createdBy: null,
  }) as ApiKeyContext;

const call = (method: string, params?: object, id: number | undefined = 1) =>
  ({ jsonrpc: '2.0', id, method, params }) as const;

describe('MCP handleRpc', () => {
  it('negotiates the protocol version', async () => {
    const known = await handleRpc(
      ctx([]),
      call('initialize', { protocolVersion: '2025-03-26' }),
      'Test'
    );
    expect(known?.result).toMatchObject({
      protocolVersion: '2025-03-26',
      serverInfo: { name: 'Test' },
      capabilities: { tools: {} },
    });
    const unknown = await handleRpc(
      ctx([]),
      call('initialize', { protocolVersion: '1999-01-01' }),
      'Test'
    );
    expect(unknown?.result).toMatchObject({
      protocolVersion: SUPPORTED_PROTOCOLS[0],
    });
  });

  it('returns nothing for notifications', async () => {
    expect(
      await handleRpc(
        ctx([]),
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        'T'
      )
    ).toBeNull();
  });

  it('lists only tools the key may call', async () => {
    const r = await handleRpc(ctx(['social:read']), call('tools/list'), 'T');
    const names = (r?.result as { tools: { name: string }[] }).tools.map(
      (t) => t.name
    );
    expect(names).toContain('list_social_accounts');
    expect(names).not.toContain('create_social_post');
    expect(names).not.toContain('search_contacts');
  });

  it('refuses a tool without its scope as a tool error', async () => {
    const r = await handleRpc(
      ctx(['social:read']),
      call('tools/call', { name: 'create_social_post', arguments: {} }),
      'T'
    );
    expect(r?.result).toMatchObject({ isError: true });
  });

  it('rejects unknown methods, tools and malformed messages', async () => {
    expect(
      (await handleRpc(ctx([]), call('resources/list'), 'T'))?.error?.code
    ).toBe(RPC.methodNotFound);
    expect(
      (
        await handleRpc(
          ctx(['social:read']),
          call('tools/call', { name: 'nope' }),
          'T'
        )
      )?.error?.code
    ).toBe(RPC.invalidParams);
    expect((await handleRpc(ctx([]), { foo: 1 }, 'T'))?.error?.code).toBe(
      RPC.invalidRequest
    );
  });
});
