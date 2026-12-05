// ============================================================
// /api/mcp — MCP server (Streamable HTTP, stateless, JSON only).
//
//   POST  one JSON-RPC message (or a batch) → JSON response,
//         202 for notifications
//   GET   405: no server-initiated stream
// Auth: `Authorization: Bearer <API key>` (Settings → API keys); the
// key's scopes decide which tools are listed and callable.
// ============================================================

import { NextResponse } from 'next/server';

import { ApiError } from '@/lib/api/v1/respond';
import { requireApiKey } from '@/lib/auth/api-context';
import { appName } from '@/lib/brand';
import { handleRpc, rpcError, RPC } from '@/lib/mcp/server';

export const maxDuration = 60;

const MAX_BATCH = 20;

export async function POST(request: Request) {
  let ctx;
  try {
    ctx = await requireApiKey(request);
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 401;
    const message = err instanceof Error ? err.message : 'Unauthorized';
    return NextResponse.json(rpcError(null, RPC.invalidRequest, message), {
      status,
      headers: {
        ...(err instanceof ApiError ? err.headers : {}),
        ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
      },
    });
  }

  const body = await request.json().catch(() => undefined);
  if (body === undefined) {
    return NextResponse.json(rpcError(null, RPC.parse, 'Parse error'), {
      status: 400,
    });
  }

  const name = `${appName()} MCP`;
  if (Array.isArray(body)) {
    if (body.length === 0 || body.length > MAX_BATCH) {
      return NextResponse.json(
        rpcError(null, RPC.invalidRequest, 'Invalid batch'),
        { status: 400 }
      );
    }
    const out = (
      await Promise.all(body.map((m) => handleRpc(ctx, m, name)))
    ).filter((r) => r !== null);
    return out.length
      ? NextResponse.json(out)
      : new NextResponse(null, { status: 202 });
  }

  const out = await handleRpc(ctx, body, name);
  return out ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
}

export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}

export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}
