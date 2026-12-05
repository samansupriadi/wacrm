// ============================================================
// Post creation for API-key callers (REST /api/v1/social/posts and the
// MCP server) — one place for the public request shape:
//   { content, media?, targets: [{account_id}] | account_ids,
//     scheduled_at?, draft? }
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { isAccountSuspended } from '@/lib/billing/server';

import { parsePostInput, postRow } from './posts';
import { claimPost, runPost } from './service';
import type { IssueWithPlatform } from './types';

export const API_POST_MESSAGES: Record<string, string> = {
  badRequest:
    'Malformed body: content (string), media ([{url, kind}]), targets ([{account_id}]) expected',
  badSchedule: 'scheduled_at must be an ISO time from now up to a year ahead',
  unknownTarget:
    'One or more account_id values are not connected to this workspace',
  invalid: 'The post cannot be published to the chosen targets',
};

export type ApiCreateResult =
  | { ok: true; id: string; status: string }
  | {
      ok: false;
      httpStatus: number;
      code: 'bad_request' | 'invalid_post' | 'forbidden';
      message: string;
      issues: IssueWithPlatform[];
    };

export async function createPostFromApi(
  ctx: {
    supabase: SupabaseClient;
    accountId: string;
    createdBy: string | null;
  },
  body: Record<string, unknown> | null
): Promise<ApiCreateResult> {
  const bad = (message: string): ApiCreateResult => ({
    ok: false,
    httpStatus: 400,
    code: 'bad_request',
    message,
    issues: [],
  });
  if (!body || typeof body !== 'object')
    return bad(API_POST_MESSAGES.badRequest);

  const targetIds = Array.isArray(body.account_ids)
    ? body.account_ids
    : (Array.isArray(body.targets) ? body.targets : []).map((t) =>
        t && typeof t === 'object'
          ? (t as Record<string, unknown>).account_id
          : t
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
    return {
      ok: false,
      httpStatus: 400,
      code: parsed.error === 'invalid' ? 'invalid_post' : 'bad_request',
      message: API_POST_MESSAGES[parsed.error],
      issues: parsed.issues ?? [],
    };
  }
  if (mode !== 'draft' && (await isAccountSuspended(ctx.accountId))) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'forbidden',
      message: 'This workspace is suspended',
      issues: [],
    };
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
  return { ok: true, id: data.id as string, status };
}
