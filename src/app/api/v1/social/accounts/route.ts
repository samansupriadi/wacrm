// GET /api/v1/social/accounts — connected social destinations
// (scope: social:read). Use an `id` as a post target.

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, toApiErrorResponse } from '@/lib/api/v1/respond';
import { listAccounts } from '@/lib/social/posts';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'social:read');
    return ok(await listAccounts(ctx.supabase, ctx.accountId));
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
