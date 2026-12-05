// ============================================================
// MCP (Model Context Protocol) server — lets Claude, ChatGPT or any
// MCP client act on a workspace with an API key.
//
// Transport: Streamable HTTP, stateless, JSON responses only (no SSE
// stream, no sessions). Every request carries the API key; each tool
// requires one API scope, and tools/list only shows what the key may
// call.
//
// Spec: https://modelcontextprotocol.io/specification
// ============================================================

import type { ApiKeyContext } from '@/lib/auth/api-context';
import { hasScope, type ApiScope } from '@/lib/api-keys/scopes';
import { contactSearchFilter } from '@/lib/contacts/search-filter';
import { createPostFromApi } from '@/lib/social/api';
import { listAccounts, POST_COLUMNS } from '@/lib/social/posts';

export const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

type Json = Record<string, unknown>;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Json;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export const RPC = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
} as const;

interface ToolDef {
  name: string;
  title: string;
  description: string;
  scope: ApiScope;
  inputSchema: Json;
  annotations?: Json;
  run: (ctx: ApiKeyContext, args: Json) => Promise<unknown>;
}

class ToolInputError extends Error {}

const clampInt = (v: unknown, min: number, max: number, dflt: number) => {
  const n = typeof v === 'number' ? Math.trunc(v) : Number.NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};

const TOOLS: ToolDef[] = [
  {
    name: 'list_social_accounts',
    title: 'List social accounts',
    description:
      'Connected Facebook Pages, Instagram accounts and Telegram channels. Use their ids as account_ids when creating a post.',
    scope: 'social:read',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: async (ctx) => listAccounts(ctx.supabase, ctx.accountId),
  },
  {
    name: 'list_social_posts',
    title: 'List social posts',
    description:
      'Recent social posts (newest first) with their status and per-account results (permalink, error).',
    scope: 'social:read',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: [
            'draft',
            'scheduled',
            'publishing',
            'published',
            'partial',
            'failed',
          ],
        },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: async (ctx, args) => {
      let q = ctx.supabase
        .from('social_posts')
        .select(POST_COLUMNS)
        .eq('account_id', ctx.accountId)
        .order('created_at', { ascending: false })
        .limit(clampInt(args.limit, 1, 50, 20));
      if (typeof args.status === 'string') q = q.eq('status', args.status);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  },
  {
    name: 'create_social_post',
    title: 'Create social post',
    description:
      'Publish now, schedule, or save as a draft idea. Instagram needs at least one JPEG image or one video; media URLs must be public. Times are ISO 8601 (e.g. 2026-12-24T09:00:00+07:00).',
    scope: 'social:write',
    inputSchema: {
      type: 'object',
      properties: {
        content: {
          type: 'string',
          description: 'Caption, up to 5000 characters',
        },
        account_ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'ids from list_social_accounts',
        },
        media: {
          type: 'array',
          maxItems: 10,
          items: {
            type: 'object',
            properties: {
              url: { type: 'string' },
              kind: { type: 'string', enum: ['image', 'video'] },
            },
            required: ['url', 'kind'],
          },
        },
        scheduled_at: {
          type: 'string',
          description: 'Publish at this time; omit to publish now',
        },
        draft: { type: 'boolean', description: 'Save as an idea only' },
      },
      required: ['content'],
      additionalProperties: false,
    },
    annotations: { destructiveHint: false, openWorldHint: true },
    run: async (ctx, args) => {
      const out = await createPostFromApi(ctx, args);
      if (!out.ok) {
        throw new ToolInputError(
          `${out.message}${out.issues.length ? `: ${JSON.stringify(out.issues)}` : ''}`
        );
      }
      return { id: out.id, status: out.status };
    },
  },
  {
    name: 'get_social_analytics',
    title: 'Social analytics',
    description:
      'Totals (posts, likes, comments, shares, reach) per platform for posts published in the last N days.',
    scope: 'social:read',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'integer', enum: [7, 30, 90], default: 30 } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: async (ctx, args) => {
      const days = [7, 30, 90].includes(args.days as number)
        ? (args.days as number)
        : 30;
      const since = new Date(Date.now() - days * 864e5).toISOString();
      const { data, error } = await ctx.supabase
        .from('social_post_results')
        .select('post_id, platform, metrics')
        .eq('account_id', ctx.accountId)
        .eq('status', 'published')
        .gte('published_at', since)
        .limit(1000);
      if (error) throw error;
      const by: Record<string, Json> = {};
      for (const r of data ?? []) {
        const p = (by[r.platform as string] ??= {
          posts: 0,
          likes: 0,
          comments: 0,
          shares: 0,
          reach: 0,
        }) as Record<string, number>;
        p.posts += 1;
        const m = (r.metrics ?? {}) as Record<string, number | null>;
        for (const k of ['likes', 'comments', 'shares', 'reach'])
          p[k] += typeof m[k] === 'number' ? (m[k] as number) : 0;
      }
      return { days, byPlatform: by };
    },
  },
  {
    name: 'search_contacts',
    title: 'Search contacts',
    description: 'Find CRM contacts by name or phone number.',
    scope: 'contacts:read',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    run: async (ctx, args) => {
      let q = ctx.supabase
        .from('contacts')
        .select('id, name, phone, email, created_at')
        .eq('account_id', ctx.accountId)
        .order('created_at', { ascending: false })
        .limit(clampInt(args.limit, 1, 50, 20));
      const filter = contactSearchFilter(
        typeof args.query === 'string' ? args.query : ''
      );
      if (filter) q = q.or(filter);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  },
];

export function visibleTools(scopes: string[]) {
  return TOOLS.filter((t) => hasScope(scopes, t.scope)).map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    ...(t.annotations ? { annotations: t.annotations } : {}),
  }));
}

const reply = (id: JsonRpcRequest['id'], result: unknown): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id: id ?? null,
  result,
});

export const rpcError = (
  id: JsonRpcRequest['id'],
  code: number,
  message: string
): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: { code, message },
});

/**
 * Handle one JSON-RPC message. Returns null for notifications (no id),
 * which the transport answers with 202.
 */
export async function handleRpc(
  ctx: ApiKeyContext,
  msg: unknown,
  serverName: string
): Promise<JsonRpcResponse | null> {
  if (
    !msg ||
    typeof msg !== 'object' ||
    (msg as Json).jsonrpc !== '2.0' ||
    typeof (msg as Json).method !== 'string'
  ) {
    return rpcError(null, RPC.invalidRequest, 'Invalid JSON-RPC request');
  }
  const req = msg as JsonRpcRequest;
  const isNotification = req.id === undefined;
  const params = (req.params ?? {}) as Json;

  if (isNotification) return null;

  switch (req.method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      const protocolVersion =
        typeof asked === 'string' && SUPPORTED_PROTOCOLS.includes(asked)
          ? asked
          : SUPPORTED_PROTOCOLS[0];
      return reply(req.id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: serverName, version: '1.0.0' },
        instructions:
          'Social media scheduling and CRM for one workspace. Call list_social_accounts first to get account ids, then create_social_post. Instagram needs media.',
      });
    }
    case 'ping':
      return reply(req.id, {});
    case 'tools/list':
      return reply(req.id, { tools: visibleTools(ctx.scopes) });
    case 'tools/call': {
      const name = params.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool)
        return rpcError(
          req.id,
          RPC.invalidParams,
          `Unknown tool: ${String(name)}`
        );
      if (!hasScope(ctx.scopes, tool.scope)) {
        return reply(req.id, {
          isError: true,
          content: [
            {
              type: 'text',
              text: `This API key is missing the '${tool.scope}' scope`,
            },
          ],
        });
      }
      const args =
        params.arguments && typeof params.arguments === 'object'
          ? (params.arguments as Json)
          : {};
      try {
        const data = await tool.run(ctx, args);
        return reply(req.id, {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: Array.isArray(data) ? { items: data } : data,
        });
      } catch (err) {
        if (err instanceof ToolInputError) {
          return reply(req.id, {
            isError: true,
            content: [{ type: 'text', text: err.message }],
          });
        }
        console.error(`[mcp] tool ${tool.name} failed:`, err);
        return reply(req.id, {
          isError: true,
          content: [{ type: 'text', text: 'Tool failed — try again later' }],
        });
      }
    }
    default:
      return rpcError(
        req.id,
        RPC.methodNotFound,
        `Method not found: ${req.method}`
      );
  }
}
