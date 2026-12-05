// ============================================================
// Engagement adapters: read comments and metrics back from Meta for
// posts we published, reply to and hide comments. Pure HTTP — the
// sync job (engage-service.ts) stores the results.
//
// Permissions (on top of publishing):
//   Facebook   pages_read_user_content, pages_manage_engagement,
//              read_insights (reach — optional)
//   Instagram  instagram_manage_comments, instagram_manage_insights
//              (reach/saves — optional)
// Every metric is best-effort: a missing permission leaves it null.
// ============================================================

import { graphGet, graphPost, type Fetch } from './platforms';

export interface PostMetrics {
  likes: number | null;
  comments: number | null;
  shares: number | null;
  reach: number | null;
  saves: number | null;
}

export interface RemoteComment {
  externalId: string;
  parentExternalId: string | null;
  authorName: string;
  authorId: string | null;
  text: string;
  commentedAt: string;
  isHidden: boolean;
  isOwn: boolean;
}

export type EngagePlatform = 'facebook' | 'instagram';

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

async function quiet<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

interface InsightRow {
  name: string;
  values?: { value?: unknown }[];
  total_value?: { value?: unknown };
}

/** Read named metrics from an `/insights` edge response. */
export function readInsights(
  rows: InsightRow[] | undefined
): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const r of rows ?? []) {
    out[r.name] = num(r.total_value?.value) ?? num(r.values?.[0]?.value);
  }
  return out;
}

// ------------------------------------------------------------
// Metrics
// ------------------------------------------------------------

interface FbSummary {
  summary?: { total_count?: number };
}

export async function facebookMetrics(
  objectId: string,
  token: string,
  f: Fetch = fetch
): Promise<PostMetrics> {
  type Node = {
    reactions?: FbSummary;
    comments?: FbSummary;
    shares?: { count?: number };
  };
  const base =
    'reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)';
  // Posts omit `shares` when nobody shared; videos have no such field
  // at all, so retry without it and report shares as unknown.
  const withShares = await quiet(
    graphGet<Node>(objectId, token, { fields: `${base},shares` }, f)
  );
  const node =
    withShares ?? (await graphGet<Node>(objectId, token, { fields: base }, f));
  const shares = withShares ? (num(withShares.shares?.count) ?? 0) : null;
  const insights = await quiet(
    graphGet<{ data?: InsightRow[] }>(
      `${objectId}/insights`,
      token,
      { metric: 'post_impressions_unique' },
      f
    )
  );
  return {
    likes: num(node.reactions?.summary?.total_count),
    comments: num(node.comments?.summary?.total_count),
    shares,
    reach: readInsights(insights?.data).post_impressions_unique ?? null,
    saves: null,
  };
}

export async function instagramMetrics(
  mediaId: string,
  token: string,
  f: Fetch = fetch
): Promise<PostMetrics> {
  const node = await graphGet<{ like_count?: number; comments_count?: number }>(
    mediaId,
    token,
    { fields: 'like_count,comments_count' },
    f
  );
  const insights = await quiet(
    graphGet<{ data?: InsightRow[] }>(
      `${mediaId}/insights`,
      token,
      { metric: 'reach,saved,shares' },
      f
    )
  );
  const m = readInsights(insights?.data);
  return {
    likes: num(node.like_count),
    comments: num(node.comments_count),
    shares: m.shares ?? null,
    reach: m.reach ?? null,
    saves: m.saved ?? null,
  };
}

// ------------------------------------------------------------
// Comments
// ------------------------------------------------------------

interface FbComment {
  id: string;
  message?: string;
  created_time?: string;
  is_hidden?: boolean;
  from?: { id?: string; name?: string };
  parent?: { id?: string };
}

/** Latest comments (and replies) on a Page post. `pageId` marks ours. */
export async function facebookComments(
  objectId: string,
  pageId: string,
  token: string,
  f: Fetch = fetch
): Promise<RemoteComment[]> {
  const r = await graphGet<{ data?: FbComment[] }>(
    `${objectId}/comments`,
    token,
    {
      fields: 'id,message,created_time,is_hidden,from{id,name},parent{id}',
      filter: 'stream',
      order: 'reverse_chronological',
      limit: '100',
    },
    f
  );
  return (r.data ?? []).map((c) => ({
    externalId: c.id,
    parentExternalId: c.parent?.id ?? null,
    authorName: c.from?.name ?? '',
    authorId: c.from?.id ?? null,
    text: c.message ?? '',
    commentedAt: c.created_time ?? new Date().toISOString(),
    isHidden: !!c.is_hidden,
    isOwn: !!c.from?.id && c.from.id === pageId,
  }));
}

interface IgComment {
  id: string;
  text?: string;
  username?: string;
  timestamp?: string;
  hidden?: boolean;
  from?: { id?: string; username?: string };
  replies?: { data?: IgComment[] };
}

/** Comments and their replies on an Instagram media. */
export async function instagramComments(
  mediaId: string,
  igUserId: string,
  igUsername: string | null,
  token: string,
  f: Fetch = fetch
): Promise<RemoteComment[]> {
  const fields = 'id,text,username,timestamp,hidden,from{id,username}';
  const r = await graphGet<{ data?: IgComment[] }>(
    `${mediaId}/comments`,
    token,
    { fields: `${fields},replies{${fields}}`, limit: '50' },
    f
  );
  const own = (c: IgComment) =>
    c.from?.id === igUserId ||
    (!!igUsername &&
      (c.username ?? c.from?.username ?? '').toLowerCase() ===
        igUsername.toLowerCase());
  const map = (c: IgComment, parent: string | null): RemoteComment => ({
    externalId: c.id,
    parentExternalId: parent,
    authorName: c.username ?? c.from?.username ?? '',
    authorId: c.from?.id ?? null,
    text: c.text ?? '',
    commentedAt: c.timestamp ?? new Date().toISOString(),
    isHidden: !!c.hidden,
    isOwn: own(c),
  });
  const out: RemoteComment[] = [];
  for (const c of r.data ?? []) {
    out.push(map(c, null));
    for (const rep of c.replies?.data ?? []) out.push(map(rep, c.id));
  }
  return out;
}

/** Reply to a comment; returns the new comment id. */
export async function replyToComment(
  platform: EngagePlatform,
  commentId: string,
  token: string,
  message: string,
  f: Fetch = fetch
): Promise<string> {
  const path =
    platform === 'instagram' ? `${commentId}/replies` : `${commentId}/comments`;
  const r = await graphPost<{ id: string }>(path, token, { message }, f);
  return r.id;
}

export async function setCommentHidden(
  platform: EngagePlatform,
  commentId: string,
  token: string,
  hidden: boolean,
  f: Fetch = fetch
): Promise<void> {
  await graphPost(
    commentId,
    token,
    platform === 'instagram' ? { hide: hidden } : { is_hidden: hidden },
    f
  );
}

/**
 * Private reply: one DM to the commenter, sent through the Page token
 * (Messenger for Facebook, Instagram Direct for Instagram). Meta allows
 * one per comment, within 7 days of it. Needs pages_messaging /
 * instagram_manage_messages.
 */
export async function sendPrivateReply(
  commentId: string,
  token: string,
  text: string,
  f: Fetch = fetch
): Promise<void> {
  await graphPost(
    'me/messages',
    token,
    { recipient: { comment_id: commentId }, message: { text } },
    f
  );
}

// ------------------------------------------------------------
// Feed: the account's latest posts, wherever they were published.
// ------------------------------------------------------------

export interface FeedItem {
  id: string;
  caption: string;
  createdAt: string;
  permalink: string | null;
  imageUrl: string | null;
  mediaType: string | null;
  likes: number | null;
  comments: number | null;
}

export async function facebookFeed(
  pageId: string,
  token: string,
  f: Fetch = fetch
): Promise<FeedItem[]> {
  const r = await graphGet<{
    data?: {
      id: string;
      message?: string;
      created_time?: string;
      permalink_url?: string;
      full_picture?: string;
      reactions?: FbSummary;
      comments?: FbSummary;
    }[];
  }>(
    `${pageId}/published_posts`,
    token,
    {
      fields:
        'id,message,created_time,permalink_url,full_picture,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)',
      limit: '25',
    },
    f
  );
  return (r.data ?? []).map((p) => ({
    id: p.id,
    caption: p.message ?? '',
    createdAt: p.created_time ?? new Date().toISOString(),
    permalink: p.permalink_url ?? null,
    imageUrl: p.full_picture ?? null,
    mediaType: p.full_picture ? 'IMAGE' : null,
    likes: num(p.reactions?.summary?.total_count),
    comments: num(p.comments?.summary?.total_count),
  }));
}

export async function instagramFeed(
  igUserId: string,
  token: string,
  f: Fetch = fetch
): Promise<FeedItem[]> {
  const r = await graphGet<{
    data?: {
      id: string;
      caption?: string;
      media_type?: string;
      media_url?: string;
      thumbnail_url?: string;
      permalink?: string;
      timestamp?: string;
      like_count?: number;
      comments_count?: number;
    }[];
  }>(
    `${igUserId}/media`,
    token,
    {
      fields:
        'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count',
      limit: '25',
    },
    f
  );
  return (r.data ?? []).map((m) => ({
    id: m.id,
    caption: m.caption ?? '',
    createdAt: m.timestamp ?? new Date().toISOString(),
    permalink: m.permalink ?? null,
    imageUrl:
      m.media_type === 'VIDEO'
        ? (m.thumbnail_url ?? null)
        : (m.media_url ?? m.thumbnail_url ?? null),
    mediaType: m.media_type ?? null,
    likes: num(m.like_count),
    comments: num(m.comments_count),
  }));
}
