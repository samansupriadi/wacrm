// ============================================================
// /api/v1/social/posts
//
// GET  (scope social:read)  — latest 100 posts with per-target results
// POST (scope social:write) — create a post
//   {
//     "content": "Halo dari API",                 // caption
//     "media": [{ "url": "https://…/a.jpg", "kind": "image" }],  // optional
//     "targets": [{ "account_id": "<id from /social/accounts>" }],
//     "scheduled_at": "2026-12-24T02:00:00Z",     // optional
//     "draft": false                              // optional
//   }
//   No scheduled_at and not a draft → published right away.
//   Response 201: { data: { id, status } }
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, toApiErrorResponse } from '@/lib/api/v1/respond';
import { createPostFromApi } from '@/lib/social/api';
import { POST_COLUMNS } from '@/lib/social/posts';

export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'social:read');
    const { data, error } = await ctx.supabase
      .from('social_posts')
      .select(POST_COLUMNS)
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    return ok(data ?? []);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'social:write');
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const out = await createPostFromApi(ctx, body);
    if (!out.ok) {
      return Response.json(
        {
          error: { code: out.code, message: out.message, issues: out.issues },
        },
        { status: out.httpStatus }
      );
    }
    return ok({ id: out.id, status: out.status }, 201);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
