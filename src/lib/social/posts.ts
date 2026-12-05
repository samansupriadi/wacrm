// ============================================================
// Create / update posts — shared by the dashboard API and the public
// API, so both validate the same way.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  parseMedia,
  validatePost,
  type IssueWithPlatform,
  type PostMedia,
  type SocialAccountSummary,
  type SocialPlatform,
} from './types';

export type SaveMode = 'draft' | 'schedule' | 'now';

export interface PostInput {
  caption: string;
  media: PostMedia[];
  targetIds: string[];
  mode: SaveMode;
  scheduledAt: string | null;
}

export type ParseResult =
  | { ok: true; input: PostInput; platforms: SocialPlatform[] }
  | {
      ok: false;
      error: 'badRequest' | 'badSchedule' | 'unknownTarget' | 'invalid';
      issues?: IssueWithPlatform[];
    };

export const SOCIAL_ACCOUNT_COLUMNS =
  'id, platform, external_id, name, username';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listAccounts(
  db: SupabaseClient,
  accountId: string
): Promise<SocialAccountSummary[]> {
  const { data } = await db
    .from('social_accounts')
    .select(SOCIAL_ACCOUNT_COLUMNS)
    .eq('account_id', accountId)
    .order('created_at');
  return (data ?? []) as SocialAccountSummary[];
}

/** Parse + validate untrusted input against the account's connected accounts. */
export async function parsePostInput(
  db: SupabaseClient,
  accountId: string,
  raw: Record<string, unknown> | null,
  now = new Date()
): Promise<ParseResult> {
  if (!raw || typeof raw !== 'object')
    return { ok: false, error: 'badRequest' };

  const caption = typeof raw.caption === 'string' ? raw.caption : '';
  const media = parseMedia(raw.media);
  const mode = raw.mode;
  const targetIds = Array.isArray(raw.targetIds) ? raw.targetIds : [];
  if (
    media === null ||
    (mode !== 'draft' && mode !== 'schedule' && mode !== 'now') ||
    !targetIds.every((id) => typeof id === 'string' && UUID.test(id))
  ) {
    return { ok: false, error: 'badRequest' };
  }
  const ids = [...new Set(targetIds as string[])];

  let scheduledAt: string | null = null;
  if (mode === 'schedule') {
    const t =
      typeof raw.scheduledAt === 'string' ? Date.parse(raw.scheduledAt) : NaN;
    // A minute of slack for clock skew; a year out is plenty.
    if (
      !Number.isFinite(t) ||
      t < now.getTime() - 60_000 ||
      t > now.getTime() + 366 * 864e5
    ) {
      return { ok: false, error: 'badSchedule' };
    }
    scheduledAt = new Date(t).toISOString();
  } else if (mode === 'now') {
    scheduledAt = now.toISOString();
  } else if (
    typeof raw.scheduledAt === 'string' &&
    Number.isFinite(Date.parse(raw.scheduledAt))
  ) {
    // Drafts may carry a planned date for the calendar.
    scheduledAt = new Date(Date.parse(raw.scheduledAt)).toISOString();
  }

  const accounts = await listAccounts(db, accountId);
  const known = new Map(accounts.map((a) => [a.id, a]));
  if (ids.some((id) => !known.has(id)))
    return { ok: false, error: 'unknownTarget' };
  const platforms = [...new Set(ids.map((id) => known.get(id)!.platform))];

  const issues = validatePost(
    { caption, media, platforms },
    { requireTargets: mode !== 'draft' }
  );
  if (issues.length > 0) return { ok: false, error: 'invalid', issues };

  return {
    ok: true,
    input: { caption, media, targetIds: ids, mode, scheduledAt },
    platforms,
  };
}

/** Row values for an insert/update from validated input. */
export function postRow(input: PostInput) {
  return {
    caption: input.caption,
    media: input.media,
    target_ids: input.targetIds,
    scheduled_at: input.scheduledAt,
    status: input.mode === 'draft' ? 'draft' : 'scheduled',
  };
}

export const POST_COLUMNS =
  'id, caption, media, target_ids, status, scheduled_at, published_at, created_at, updated_at, created_by, social_post_results(id, social_account_id, platform, target_name, status, permalink, error, published_at)';
