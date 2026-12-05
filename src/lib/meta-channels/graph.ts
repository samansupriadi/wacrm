// ============================================================
// Graph API calls for Instagram Direct + Facebook Messenger
// (Messenger Platform, connected through a Facebook Page).
//
// Docs:
//   https://developers.facebook.com/docs/messenger-platform
//   https://developers.facebook.com/docs/messenger-platform/instagram
// ============================================================

export const GRAPH_VERSION = 'v21.0';
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

export type MetaChannel = 'instagram' | 'messenger';

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null = null
  ) {
    super(message);
    this.name = 'GraphError';
  }
}

async function graph<T>(
  path: string,
  init: {
    method?: 'GET' | 'POST' | 'DELETE';
    token: string;
    query?: Record<string, string>;
    body?: unknown;
  },
  fetchImpl: typeof fetch = fetch
): Promise<T> {
  const url = new URL(`${GRAPH}/${path.replace(/^\//, '')}`);
  for (const [k, v] of Object.entries(init.query ?? {}))
    url.searchParams.set(k, v);
  const res = await fetchImpl(url, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${init.token}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => null)) as
    (T & { error?: { message?: string; code?: number } }) | null;
  if (!res.ok || !data || data.error) {
    throw new GraphError(
      data?.error?.message ?? `Graph API HTTP ${res.status}`,
      res.status,
      data?.error?.code ?? null
    );
  }
  return data;
}

/** Short-lived user token (from FB.login) → long-lived (~60 days). */
export async function exchangeLongLivedUserToken(
  appId: string,
  appSecret: string,
  shortToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const url = new URL(`${GRAPH}/oauth/access_token`);
  url.searchParams.set('grant_type', 'fb_exchange_token');
  url.searchParams.set('client_id', appId);
  url.searchParams.set('client_secret', appSecret);
  url.searchParams.set('fb_exchange_token', shortToken);
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  const data = (await res.json().catch(() => null)) as {
    access_token?: string;
    error?: { message?: string };
  } | null;
  if (!res.ok || !data?.access_token) {
    throw new GraphError(
      data?.error?.message ?? 'token exchange failed',
      res.status
    );
  }
  return data.access_token;
}

export interface ManagedPage {
  id: string;
  name: string;
  /** Page token — never expires when derived from a long-lived user token. */
  access_token: string;
  instagram_business_account?: { id: string; username?: string } | null;
}

/** Pages the user manages, with their tokens and linked IG account. */
export async function listManagedPages(
  userToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<ManagedPage[]> {
  const data = await graph<{ data: ManagedPage[] }>(
    'me/accounts',
    {
      token: userToken,
      query: {
        fields: 'id,name,access_token,instagram_business_account{id,username}',
        limit: '100',
      },
    },
    fetchImpl
  );
  return data.data ?? [];
}

/** Page details from a Page token (manual connect path). */
export async function getPage(
  pageId: string,
  pageToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  id: string;
  name: string;
  instagram_business_account?: { id: string; username?: string } | null;
}> {
  return graph(
    pageId,
    {
      token: pageToken,
      query: { fields: 'id,name,instagram_business_account{id,username}' },
    },
    fetchImpl
  );
}

/**
 * Subscribe the app to the Page's webhooks: messaging (Messenger +
 * Instagram Direct) and `feed` (Page comments, for the social inbox).
 * The call REPLACES the field list, so every caller sends all of them.
 */
export async function subscribePage(
  pageId: string,
  pageToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  await graph(
    `${pageId}/subscribed_apps`,
    {
      method: 'POST',
      token: pageToken,
      query: {
        subscribed_fields:
          'messages,messaging_postbacks,message_reads,message_deliveries,feed',
      },
    },
    fetchImpl
  );
}

export interface SenderProfile {
  name: string | null;
  username: string | null;
  avatarUrl: string | null;
}

/** Best-effort sender profile; never throws. */
export async function fetchSenderProfile(
  channel: MetaChannel,
  senderId: string,
  pageToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<SenderProfile> {
  try {
    if (channel === 'instagram') {
      const p = await graph<{
        name?: string;
        username?: string;
        profile_pic?: string;
      }>(
        senderId,
        { token: pageToken, query: { fields: 'name,username,profile_pic' } },
        fetchImpl
      );
      return {
        name: p.name ?? p.username ?? null,
        username: p.username ?? null,
        avatarUrl: p.profile_pic ?? null,
      };
    }
    const p = await graph<{
      first_name?: string;
      last_name?: string;
      profile_pic?: string;
    }>(
      senderId,
      {
        token: pageToken,
        query: { fields: 'first_name,last_name,profile_pic' },
      },
      fetchImpl
    );
    const name = [p.first_name, p.last_name].filter(Boolean).join(' ') || null;
    return { name, username: null, avatarUrl: p.profile_pic ?? null };
  } catch {
    return { name: null, username: null, avatarUrl: null };
  }
}

export type OutgoingMessage =
  | { kind: 'text'; text: string }
  | { kind: 'image' | 'video' | 'audio' | 'file'; url: string };

export function buildSendBody(
  recipientId: string,
  msg: OutgoingMessage
): Record<string, unknown> {
  return {
    recipient: { id: recipientId },
    messaging_type: 'RESPONSE',
    message:
      msg.kind === 'text'
        ? { text: msg.text }
        : {
            attachment: {
              type: msg.kind,
              payload: { url: msg.url, is_reusable: false },
            },
          },
  };
}

/** Send through the Page. Returns Meta's message id (mid). */
export async function sendPageMessage(
  pageToken: string,
  recipientId: string,
  msg: OutgoingMessage,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const data = await graph<{ message_id?: string; recipient_id?: string }>(
    'me/messages',
    { method: 'POST', token: pageToken, body: buildSendBody(recipientId, msg) },
    fetchImpl
  );
  if (!data.message_id)
    throw new GraphError('Graph API returned no message_id', 502);
  return data.message_id;
}
