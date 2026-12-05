// ============================================================
// Platform adapters for social publishing. Each takes a decrypted
// token and the post, talks to the platform, and returns either
// "published" (with the platform's id and a link) or, for Instagram
// videos, "processing" with a media container to check later.
//
// Every call takes an injectable fetch for tests.
//
// Docs:
//   Facebook Pages  https://developers.facebook.com/docs/pages-api/posts
//   Instagram       https://developers.facebook.com/docs/instagram-platform/content-publishing
//   Telegram        https://core.telegram.org/bots/api
// ============================================================

import { GRAPH_VERSION } from '@/lib/meta-channels/graph';

import { TELEGRAM_MAX_MEDIA_CAPTION, type PostMedia } from './types';

const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

export class PublishError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PublishError';
  }
}

export type PublishOutcome =
  | { status: 'published'; externalId: string; permalink: string | null }
  | { status: 'processing'; containerId: string };

export type Fetch = typeof fetch;

export async function graphPost<T>(
  path: string,
  token: string,
  body: Record<string, unknown>,
  f: Fetch
): Promise<T> {
  const res = await f(`${GRAPH}/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
  return readGraph<T>(res);
}

export async function graphGet<T>(
  path: string,
  token: string,
  query: Record<string, string>,
  f: Fetch
): Promise<T> {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await f(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  return readGraph<T>(res);
}

async function readGraph<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as
    (T & { error?: { message?: string; error_user_msg?: string } }) | null;
  if (!res.ok || !data || data.error) {
    const e = data?.error;
    throw new PublishError(
      e?.error_user_msg || e?.message || `Graph API HTTP ${res.status}`
    );
  }
  return data;
}

// ------------------------------------------------------------
// Facebook Page
// ------------------------------------------------------------
export async function publishFacebook(
  pageId: string,
  pageToken: string,
  caption: string,
  media: PostMedia[],
  f: Fetch = fetch
): Promise<PublishOutcome> {
  const link = (id: string) => `https://www.facebook.com/${id}`;

  if (media.length === 0) {
    const r = await graphPost<{ id: string }>(
      `${pageId}/feed`,
      pageToken,
      { message: caption },
      f
    );
    return { status: 'published', externalId: r.id, permalink: link(r.id) };
  }

  if (media[0].kind === 'video') {
    const r = await graphPost<{ id: string }>(
      `${pageId}/videos`,
      pageToken,
      { file_url: media[0].url, description: caption },
      f
    );
    return { status: 'published', externalId: r.id, permalink: link(r.id) };
  }

  if (media.length === 1) {
    const r = await graphPost<{ id: string; post_id?: string }>(
      `${pageId}/photos`,
      pageToken,
      { url: media[0].url, caption },
      f
    );
    const id = r.post_id ?? r.id;
    return { status: 'published', externalId: id, permalink: link(id) };
  }

  // Several photos: upload unpublished, then one feed post with all.
  const photoIds: string[] = [];
  for (const m of media) {
    const r = await graphPost<{ id: string }>(
      `${pageId}/photos`,
      pageToken,
      { url: m.url, published: false },
      f
    );
    photoIds.push(r.id);
  }
  const r = await graphPost<{ id: string }>(
    `${pageId}/feed`,
    pageToken,
    {
      message: caption,
      attached_media: photoIds.map((id) => ({ media_fbid: id })),
    },
    f
  );
  return { status: 'published', externalId: r.id, permalink: link(r.id) };
}

// ------------------------------------------------------------
// Instagram (professional account, through its Page token)
// ------------------------------------------------------------
async function instagramPermalink(
  mediaId: string,
  token: string,
  f: Fetch
): Promise<string | null> {
  try {
    const r = await graphGet<{ permalink?: string }>(
      mediaId,
      token,
      { fields: 'permalink' },
      f
    );
    return r.permalink ?? null;
  } catch {
    return null;
  }
}

export async function publishInstagramContainer(
  igUserId: string,
  token: string,
  containerId: string,
  f: Fetch = fetch
): Promise<PublishOutcome> {
  const r = await graphPost<{ id: string }>(
    `${igUserId}/media_publish`,
    token,
    { creation_id: containerId },
    f
  );
  return {
    status: 'published',
    externalId: r.id,
    permalink: await instagramPermalink(r.id, token, f),
  };
}

export async function publishInstagram(
  igUserId: string,
  token: string,
  caption: string,
  media: PostMedia[],
  f: Fetch = fetch
): Promise<PublishOutcome> {
  if (media.length === 0) {
    throw new PublishError('Instagram posts need at least one photo or video');
  }

  if (media[0].kind === 'video') {
    // Reels are encoded asynchronously; the scheduler checks back.
    const c = await graphPost<{ id: string }>(
      `${igUserId}/media`,
      token,
      { media_type: 'REELS', video_url: media[0].url, caption },
      f
    );
    return { status: 'processing', containerId: c.id };
  }

  let containerId: string;
  if (media.length === 1) {
    const c = await graphPost<{ id: string }>(
      `${igUserId}/media`,
      token,
      { image_url: media[0].url, caption },
      f
    );
    containerId = c.id;
  } else {
    const children: string[] = [];
    for (const m of media) {
      const c = await graphPost<{ id: string }>(
        `${igUserId}/media`,
        token,
        { image_url: m.url, is_carousel_item: true },
        f
      );
      children.push(c.id);
    }
    const c = await graphPost<{ id: string }>(
      `${igUserId}/media`,
      token,
      { media_type: 'CAROUSEL', children: children.join(','), caption },
      f
    );
    containerId = c.id;
  }

  try {
    return await publishInstagramContainer(igUserId, token, containerId, f);
  } catch (err) {
    // "Media not ready" — let the scheduler retry this container.
    if (
      err instanceof PublishError &&
      /not (yet )?ready|9007/i.test(err.message)
    ) {
      return { status: 'processing', containerId };
    }
    throw err;
  }
}

export type ContainerState =
  'FINISHED' | 'IN_PROGRESS' | 'ERROR' | 'EXPIRED' | 'PUBLISHED';

export async function instagramContainerState(
  containerId: string,
  token: string,
  f: Fetch = fetch
): Promise<{ state: ContainerState; message: string | null }> {
  const r = await graphGet<{ status_code?: string; status?: string }>(
    containerId,
    token,
    { fields: 'status_code,status' },
    f
  );
  const code = (r.status_code ?? 'IN_PROGRESS').toUpperCase() as ContainerState;
  return { state: code, message: r.status ?? null };
}

// ------------------------------------------------------------
// Telegram (bot posting into a channel or group)
// ------------------------------------------------------------
async function telegram<T>(
  botToken: string,
  method: string,
  body: Record<string, unknown>,
  f: Fetch
): Promise<T> {
  const res = await f(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    result?: T;
    description?: string;
  } | null;
  if (!data?.ok || data.result === undefined) {
    throw new PublishError(data?.description ?? `Telegram HTTP ${res.status}`);
  }
  return data.result;
}

interface TgMessage {
  message_id: number;
  chat: { id: number; username?: string };
}

const tgLink = (m: TgMessage) =>
  m.chat.username ? `https://t.me/${m.chat.username}/${m.message_id}` : null;

export async function publishTelegram(
  botToken: string,
  chatId: string,
  caption: string,
  media: PostMedia[],
  f: Fetch = fetch
): Promise<PublishOutcome> {
  const done = (m: TgMessage): PublishOutcome => ({
    status: 'published',
    externalId: String(m.message_id),
    permalink: tgLink(m),
  });

  if (media.length === 0) {
    return done(
      await telegram<TgMessage>(
        botToken,
        'sendMessage',
        { chat_id: chatId, text: caption },
        f
      )
    );
  }

  // Media captions are capped; a longer text goes out as its own message.
  const fits = caption.length <= TELEGRAM_MAX_MEDIA_CAPTION;
  const mediaCaption = fits ? caption : undefined;

  let first: TgMessage;
  if (media.length === 1) {
    const m = media[0];
    first = await telegram<TgMessage>(
      botToken,
      m.kind === 'video' ? 'sendVideo' : 'sendPhoto',
      {
        chat_id: chatId,
        [m.kind === 'video' ? 'video' : 'photo']: m.url,
        ...(mediaCaption ? { caption: mediaCaption } : {}),
      },
      f
    );
  } else {
    const sent = await telegram<TgMessage[]>(
      botToken,
      'sendMediaGroup',
      {
        chat_id: chatId,
        media: media.map((m, i) => ({
          type: m.kind === 'video' ? 'video' : 'photo',
          media: m.url,
          ...(i === 0 && mediaCaption ? { caption: mediaCaption } : {}),
        })),
      },
      f
    );
    first = sent[0];
  }
  if (!fits && caption.trim()) {
    await telegram<TgMessage>(
      botToken,
      'sendMessage',
      { chat_id: chatId, text: caption },
      f
    );
  }
  return done(first);
}

/** Validate a bot token and that the bot can post in `chat`. */
export async function inspectTelegramChat(
  botToken: string,
  chat: string,
  f: Fetch = fetch
): Promise<{ id: string; title: string; username: string | null }> {
  const me = await telegram<{ id: number; username?: string }>(
    botToken,
    'getMe',
    {},
    f
  );
  const c = await telegram<{
    id: number;
    title?: string;
    username?: string;
    first_name?: string;
    type: string;
  }>(botToken, 'getChat', { chat_id: chat }, f);
  const member = await telegram<{
    status: string;
    can_post_messages?: boolean;
  }>(botToken, 'getChatMember', { chat_id: c.id, user_id: me.id }, f);
  const canPost =
    member.status === 'creator' ||
    (member.status === 'administrator' &&
      (c.type !== 'channel' || member.can_post_messages !== false)) ||
    (member.status === 'member' && c.type !== 'channel');
  if (!canPost) {
    throw new PublishError('BOT_NOT_ADMIN');
  }
  return {
    id: String(c.id),
    title: c.title ?? c.first_name ?? String(c.id),
    username: c.username ?? null,
  };
}
