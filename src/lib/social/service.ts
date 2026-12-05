// ============================================================
// Social publishing — server side (service role). Runs a post against
// each of its targets, records per-target results, and rolls the post
// status up. Used by "publish now", the retry button and the cron.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { decrypt } from '@/lib/whatsapp/encryption';

import {
  instagramContainerState,
  publishFacebook,
  publishInstagram,
  publishInstagramContainer,
  publishTelegram,
  type PublishOutcome,
} from './platforms';
import {
  rollUpStatus,
  type PostMedia,
  type ResultStatus,
  type SocialPlatform,
} from './types';

/** Give up on an Instagram video Meta hasn't finished after this long. */
const PROCESSING_TIMEOUT_MS = 30 * 60 * 1000;

interface PostRow {
  id: string;
  account_id: string;
  caption: string;
  media: PostMedia[];
  target_ids: string[];
  status: string;
  published_at: string | null;
}

interface AccountRow {
  id: string;
  platform: SocialPlatform;
  external_id: string;
  name: string;
  username: string | null;
  page_id: string | null;
  access_token: string;
}

interface ResultRow {
  id: string;
  post_id: string;
  social_account_id: string | null;
  platform: SocialPlatform;
  status: ResultStatus;
  container_id: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
}

const errText = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).slice(0, 500);

const displayName = (a: AccountRow) =>
  a.platform === 'instagram' && a.username ? `@${a.username}` : a.name;

export async function publishToAccount(
  account: AccountRow,
  caption: string,
  media: PostMedia[],
  f: typeof fetch = fetch
): Promise<PublishOutcome> {
  const token = decrypt(account.access_token);
  switch (account.platform) {
    case 'facebook':
      return publishFacebook(account.external_id, token, caption, media, f);
    case 'instagram':
      return publishInstagram(account.external_id, token, caption, media, f);
    case 'telegram':
      return publishTelegram(token, account.external_id, caption, media, f);
  }
}

async function saveResult(
  db: SupabaseClient,
  post: PostRow,
  account: AccountRow | null,
  accountId: string,
  patch: {
    status: ResultStatus;
    container_id?: string | null;
    external_id?: string | null;
    permalink?: string | null;
    error?: string | null;
  },
  attempts: number
) {
  const { error } = await db.from('social_post_results').upsert(
    {
      post_id: post.id,
      account_id: post.account_id,
      social_account_id: accountId,
      platform: account?.platform ?? 'facebook',
      target_name: account ? displayName(account) : '',
      attempts,
      published_at:
        patch.status === 'published' ? new Date().toISOString() : null,
      container_id: null,
      external_id: null,
      permalink: null,
      error: null,
      ...patch,
    },
    { onConflict: 'post_id,social_account_id' }
  );
  if (error) console.error('[social] save result failed:', error);
}

/** Recompute and store a post's status from its results. */
export async function rollUpPost(
  db: SupabaseClient,
  postId: string
): Promise<string> {
  const { data: post } = await db
    .from('social_posts')
    .select('target_ids, published_at')
    .eq('id', postId)
    .maybeSingle();
  if (!post) return 'failed';
  const { data: results } = await db
    .from('social_post_results')
    .select('status, published_at')
    .eq('post_id', postId);
  const rows = (results ?? []) as {
    status: ResultStatus;
    published_at: string | null;
  }[];
  const status = rollUpStatus(rows, (post.target_ids as string[]).length);
  const firstPublished = rows
    .map((r) => r.published_at)
    .filter((x): x is string => !!x)
    .sort()[0];
  await db
    .from('social_posts')
    .update({
      status,
      // Still waiting on Instagram: keep it "publishing" but release the
      // lock so a crashed run doesn't hold it.
      locked_at: status === 'publishing' ? new Date().toISOString() : null,
      published_at: post.published_at ?? firstPublished ?? null,
    })
    .eq('id', postId);
  return status;
}

/** Publish a claimed post ('publishing') to every target not yet done. */
export async function runPost(
  postId: string,
  f: typeof fetch = fetch
): Promise<string> {
  const db = supabaseAdmin();
  const { data: postData } = await db
    .from('social_posts')
    .select('id, account_id, caption, media, target_ids, status, published_at')
    .eq('id', postId)
    .maybeSingle();
  const post = postData as PostRow | null;
  if (!post) return 'failed';

  const [{ data: accounts }, { data: existing }] = await Promise.all([
    db
      .from('social_accounts')
      .select(
        'id, platform, external_id, name, username, page_id, access_token'
      )
      .eq('account_id', post.account_id)
      .in(
        'id',
        post.target_ids.length
          ? post.target_ids
          : ['00000000-0000-0000-0000-000000000000']
      ),
    db
      .from('social_post_results')
      .select('social_account_id, status, attempts')
      .eq('post_id', post.id),
  ]);
  const byId = new Map(
    ((accounts ?? []) as AccountRow[]).map((a) => [a.id, a])
  );
  const prior = new Map(
    (
      (existing ?? []) as {
        social_account_id: string;
        status: ResultStatus;
        attempts: number;
      }[]
    ).map((r) => [r.social_account_id, r])
  );

  for (const targetId of post.target_ids) {
    const before = prior.get(targetId);
    if (before && before.status !== 'failed') continue; // done or processing
    const attempts = (before?.attempts ?? 0) + 1;
    const account = byId.get(targetId) ?? null;
    if (!account) {
      await saveResult(
        db,
        post,
        null,
        targetId,
        {
          status: 'failed',
          error: 'Account disconnected',
        },
        attempts
      );
      continue;
    }
    try {
      const out = await publishToAccount(
        account,
        post.caption,
        post.media ?? [],
        f
      );
      await saveResult(
        db,
        post,
        account,
        targetId,
        out.status === 'published'
          ? {
              status: 'published',
              external_id: out.externalId,
              permalink: out.permalink,
            }
          : { status: 'processing', container_id: out.containerId },
        attempts
      );
    } catch (err) {
      console.error(`[social] publish to ${account.platform} failed:`, err);
      await saveResult(
        db,
        post,
        account,
        targetId,
        { status: 'failed', error: errText(err) },
        attempts
      );
    }
  }
  return rollUpPost(db, post.id);
}

/** Claim a single scheduled post for an immediate run. */
export async function claimPost(
  db: SupabaseClient,
  postId: string
): Promise<boolean> {
  const { data } = await db
    .from('social_posts')
    .update({ status: 'publishing', locked_at: new Date().toISOString() })
    .eq('id', postId)
    .eq('status', 'scheduled')
    .select('id');
  return (data ?? []).length > 0;
}

/** Check Instagram containers still encoding; publish the finished ones. */
export async function pollProcessing(f: typeof fetch = fetch): Promise<number> {
  const db = supabaseAdmin();
  const { data } = await db
    .from('social_post_results')
    .select(
      'id, post_id, social_account_id, platform, status, container_id, attempts, created_at, updated_at'
    )
    .eq('status', 'processing')
    .order('updated_at')
    .limit(50);
  const rows = (data ?? []) as ResultRow[];
  const touched = new Set<string>();

  for (const r of rows) {
    const fail = async (msg: string) => {
      await db
        .from('social_post_results')
        .update({ status: 'failed', error: msg.slice(0, 500) })
        .eq('id', r.id)
        .eq('status', 'processing');
      touched.add(r.post_id);
    };
    if (!r.container_id || !r.social_account_id) {
      await fail('Missing media container');
      continue;
    }
    const { data: acc } = await db
      .from('social_accounts')
      .select('external_id, access_token')
      .eq('id', r.social_account_id)
      .maybeSingle();
    if (!acc) {
      await fail('Account disconnected');
      continue;
    }
    try {
      const token = decrypt(acc.access_token as string);
      const { state, message } = await instagramContainerState(
        r.container_id,
        token,
        f
      );
      if (state === 'ERROR' || state === 'EXPIRED') {
        await fail(message ?? `Instagram media ${state.toLowerCase()}`);
        continue;
      }
      if (state !== 'FINISHED') {
        if (Date.now() - Date.parse(r.created_at) > PROCESSING_TIMEOUT_MS) {
          await fail('Instagram took too long to process the video');
        } else {
          // Touch updated_at so the oldest-first scan rotates.
          await db
            .from('social_post_results')
            .update({ attempts: r.attempts })
            .eq('id', r.id);
        }
        continue;
      }
      // Optimistic claim: only one runner publishes a container.
      const { data: claimed } = await db
        .from('social_post_results')
        .update({ attempts: r.attempts + 1 })
        .eq('id', r.id)
        .eq('status', 'processing')
        .eq('updated_at', r.updated_at)
        .select('id');
      if (!claimed?.length) continue;
      const out = await publishInstagramContainer(
        acc.external_id as string,
        token,
        r.container_id,
        f
      );
      if (out.status === 'published') {
        await db
          .from('social_post_results')
          .update({
            status: 'published',
            external_id: out.externalId,
            permalink: out.permalink,
            published_at: new Date().toISOString(),
            container_id: null,
          })
          .eq('id', r.id);
      }
      touched.add(r.post_id);
    } catch (err) {
      await fail(errText(err));
    }
  }
  for (const postId of touched) await rollUpPost(db, postId);
  return rows.length;
}

/** Cron entry: publish due posts, then check Instagram containers. */
export async function runSocialCron(f: typeof fetch = fetch) {
  const db = supabaseAdmin();
  const { data, error } = await db.rpc('claim_due_social_posts', {
    p_limit: 20,
  });
  if (error) throw error;
  const claimed = (data ?? []) as { id: string }[];
  const statuses: Record<string, number> = {};
  for (const p of claimed) {
    const s = await runPost(p.id, f);
    statuses[s] = (statuses[s] ?? 0) + 1;
  }
  const polled = await pollProcessing(f);
  return { claimed: claimed.length, statuses, polled };
}
