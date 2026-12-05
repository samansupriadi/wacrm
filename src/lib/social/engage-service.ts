// ============================================================
// Engagement sync (service role): for recently published Facebook /
// Instagram results, read metrics and comments back from Meta and
// store them. Run by the social cron and the "Sync now" button.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { decrypt } from '@/lib/whatsapp/encryption';

import {
  facebookComments,
  facebookMetrics,
  instagramComments,
  instagramMetrics,
  type RemoteComment,
} from './engage';
import type { Fetch } from './platforms';

export const COMMENT_COLUMNS =
  'id, social_account_id, result_id, post_id, platform, external_id, parent_external_id, author_name, text, commented_at, is_hidden, is_own, status, replied_at, social_posts(caption), social_post_results(target_name, permalink)';

/** Only posts younger than this are kept in sync. */
export const SYNC_WINDOW_DAYS = 30;
/** A result is re-synced at most this often by the cron. */
const STALE_MINUTES = 15;

interface SyncRow {
  id: string;
  account_id: string;
  post_id: string;
  social_account_id: string;
  platform: 'facebook' | 'instagram';
  external_id: string;
}

interface SyncAccount {
  id: string;
  platform: string;
  external_id: string;
  username: string | null;
  access_token: string;
}

const errText = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).slice(0, 300);

/** Store fetched comments; our own replies close their parent. */
export async function storeComments(
  db: SupabaseClient,
  r: SyncRow,
  comments: RemoteComment[]
): Promise<void> {
  const row = (c: RemoteComment) => ({
    account_id: r.account_id,
    social_account_id: r.social_account_id,
    result_id: r.id,
    post_id: r.post_id,
    platform: r.platform,
    external_id: c.externalId.slice(0, 100),
    parent_external_id: c.parentExternalId?.slice(0, 100) ?? null,
    author_name: c.authorName.slice(0, 200),
    author_id: c.authorId?.slice(0, 100) ?? null,
    text: c.text.slice(0, 10000),
    commented_at: c.commentedAt,
    is_hidden: c.isHidden,
    is_own: c.isOwn,
  });
  const own = comments.filter((c) => c.isOwn);
  const others = comments.filter((c) => !c.isOwn);
  const opts = { onConflict: 'social_account_id,external_id' };
  if (others.length) {
    // No `status` here: a re-sync must not reopen a handled comment.
    const { error } = await db
      .from('social_comments')
      .upsert(others.map(row), opts);
    if (error) throw error;
  }
  if (own.length) {
    const { error } = await db.from('social_comments').upsert(
      own.map((c) => ({ ...row(c), status: 'done' })),
      opts
    );
    if (error) throw error;
    const parents = [
      ...new Set(
        own.map((c) => c.parentExternalId).filter((x): x is string => !!x)
      ),
    ];
    if (parents.length) {
      await db
        .from('social_comments')
        .update({ status: 'done' })
        .eq('social_account_id', r.social_account_id)
        .eq('status', 'new')
        .in('external_id', parents);
    }
  }
}

/** Sync one published result. Errors are thrown to the caller. */
export async function syncResult(
  db: SupabaseClient,
  r: SyncRow,
  acc: SyncAccount,
  f: Fetch = fetch
): Promise<void> {
  const token = decrypt(acc.access_token);
  const [metrics, comments] =
    r.platform === 'facebook'
      ? await Promise.all([
          facebookMetrics(r.external_id, token, f),
          facebookComments(r.external_id, acc.external_id, token, f),
        ])
      : await Promise.all([
          instagramMetrics(r.external_id, token, f),
          instagramComments(
            r.external_id,
            acc.external_id,
            acc.username,
            token,
            f
          ),
        ]);
  await storeComments(db, r, comments);
  const now = new Date().toISOString();
  await db
    .from('social_post_results')
    .update({ metrics, metrics_at: now, comments_synced_at: now })
    .eq('id', r.id);
}

/**
 * Sync the stalest recent results. With `accountId` (the dashboard's
 * "Sync now") every recent result of that account is due; the cron
 * only takes results not synced in the last STALE_MINUTES.
 */
export async function runEngageSync(
  opts: { accountId?: string; limit?: number } = {},
  f: Fetch = fetch
): Promise<{ synced: number; failed: number; errors: string[] }> {
  const db = supabaseAdmin();
  const since = new Date(Date.now() - SYNC_WINDOW_DAYS * 864e5).toISOString();
  let q = db
    .from('social_post_results')
    .select('id, account_id, post_id, social_account_id, platform, external_id')
    .eq('status', 'published')
    .in('platform', ['facebook', 'instagram'])
    .not('external_id', 'is', null)
    .not('social_account_id', 'is', null)
    .gte('published_at', since)
    .order('comments_synced_at', { ascending: true, nullsFirst: true })
    .limit(opts.limit ?? 10);
  if (opts.accountId) {
    q = q.eq('account_id', opts.accountId);
  } else {
    const stale = new Date(Date.now() - STALE_MINUTES * 60_000).toISOString();
    q = q.or(`comments_synced_at.is.null,comments_synced_at.lt.${stale}`);
  }
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []) as SyncRow[];
  if (rows.length === 0) return { synced: 0, failed: 0, errors: [] };

  const { data: accs } = await db
    .from('social_accounts')
    .select('id, platform, external_id, username, access_token')
    .in('id', [...new Set(rows.map((r) => r.social_account_id))]);
  const byId = new Map(((accs ?? []) as SyncAccount[]).map((a) => [a.id, a]));

  let synced = 0;
  const errors: string[] = [];
  for (const r of rows) {
    const acc = byId.get(r.social_account_id);
    try {
      if (!acc) throw new Error('Account disconnected');
      await syncResult(db, r, acc, f);
      synced++;
    } catch (err) {
      errors.push(errText(err));
      // Push it back in the queue so one broken post doesn't block others.
      await db
        .from('social_post_results')
        .update({ comments_synced_at: new Date().toISOString() })
        .eq('id', r.id);
    }
  }
  return { synced, failed: errors.length, errors: errors.slice(0, 5) };
}
