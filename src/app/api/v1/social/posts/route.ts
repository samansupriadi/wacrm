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
import { fail, ok, toApiErrorResponse } from '@/lib/api/v1/respond';
import { isAccountSuspended } from '@/lib/billing/server';
import { claimPost, runPost } from '@/lib/social/service';
import { parsePostInput, postRow, POST_COLUMNS } from '@/lib/social/posts';

export const maxDuration = 60;

const MESSAGES: Record<string, string> = {
  badRequest:
    'Malformed body: content (string), media ([{url, kind}]), targets ([{account_id}]) expected',
  badSchedule: 'scheduled_at must be an ISO time from now up to a year ahead',
  unknownTarget:
    'One or more account_id values are not connected to this workspace',
  invalid: 'The post cannot be published to the chosen targets',
};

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
    if (!body || typeof body !== 'object')
      return fail('bad_request', MESSAGES.badRequest, 400);

    const targets = Array.isArray(body.targets) ? body.targets : [];
    const targetIds = targets.map((t) =>
      t && typeof t === 'object' ? (t as Record<string, unknown>).account_id : t
    );
    const mode =
      body.draft === true
        ? 'draft'
        : typeof body.scheduled_at === 'string'
          ? 'schedule'
          : 'now';

    const parsed = await parsePostInput(ctx.supabase, ctx.accountId, {
      caption: typeof body.content === 'string' ? body.content : '',
      media: body.media,
      targetIds,
      mode,
      scheduledAt: body.scheduled_at,
    });
    if (!parsed.ok) {
      return Response.json(
        {
          error: {
            code: parsed.error === 'invalid' ? 'invalid_post' : 'bad_request',
            message: MESSAGES[parsed.error],
            issues: parsed.issues ?? [],
          },
        },
        { status: 400 }
      );
    }
    if (mode !== 'draft' && (await isAccountSuspended(ctx.accountId))) {
      return fail('forbidden', 'This workspace is suspended', 403);
    }

    const { data, error } = await ctx.supabase
      .from('social_posts')
      .insert({
        account_id: ctx.accountId,
        created_by: ctx.createdBy,
        ...postRow(parsed.input),
      })
      .select('id')
      .single();
    if (error) throw error;

    let status = mode === 'draft' ? 'draft' : 'scheduled';
    if (mode === 'now' && (await claimPost(ctx.supabase, data.id)))
      status = await runPost(data.id);
    return ok({ id: data.id, status }, 201);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
