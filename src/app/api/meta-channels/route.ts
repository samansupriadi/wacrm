// ============================================================
// /api/meta-channels — connect Instagram Direct / Facebook Messenger.
//
//   GET    — connected channels (no tokens) + whether FB login is set up
//   POST   { action: 'pages', userAccessToken }
//            → Pages the user manages (no tokens returned)
//   POST   { action: 'connect', userAccessToken, pageId, channels[] }
//            → connect via Facebook Login (page token derived server-side
//              from a long-lived user token, so it doesn't expire)
//   POST   { action: 'manual', pageId, pageAccessToken, channels[] }
//            → connect with a pasted Page access token
//   DELETE ?channel=instagram|messenger
// Admin+ for everything.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import { encrypt } from '@/lib/whatsapp/encryption';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import {
  exchangeLongLivedUserToken,
  getPage,
  GraphError,
  listManagedPages,
  subscribePage,
  type MetaChannel,
} from '@/lib/meta-channels/graph';

const t = getT('Channels.errors');
const CHANNELS: readonly MetaChannel[] = ['instagram', 'messenger'];

function appCreds(): { appId: string; appSecret: string } | null {
  const appId = (
    process.env.NEXT_PUBLIC_META_APP_ID ??
    process.env.META_APP_ID ??
    ''
  ).trim();
  const appSecret =
    (process.env.META_APP_SECRET ?? '').split(',')[0]?.trim() ?? '';
  return appId && appSecret ? { appId, appSecret } : null;
}

function parseChannels(raw: unknown): MetaChannel[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out = [...new Set(raw)].filter((c): c is MetaChannel =>
    CHANNELS.includes(c as MetaChannel)
  );
  return out.length === raw.length ? out : null;
}

const isId = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9]{5,25}$/.test(v);

export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const { data } = await supabaseAdmin()
      .from('meta_channels')
      .select(
        'channel, page_id, page_name, ig_account_id, ig_username, created_at'
      )
      .eq('account_id', ctx.accountId);
    return NextResponse.json({
      channels: data ?? [],
      fbLoginEnabled: appCreds() !== null,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

async function saveChannels(
  accountId: string,
  userId: string,
  page: {
    id: string;
    name: string;
    instagram_business_account?: { id: string; username?: string } | null;
  },
  pageToken: string,
  channels: MetaChannel[]
): Promise<NextResponse> {
  if (channels.includes('instagram') && !page.instagram_business_account?.id) {
    return NextResponse.json({ error: t('noInstagram') }, { status: 400 });
  }

  try {
    await subscribePage(page.id, pageToken);
  } catch (err) {
    console.error('[meta-channels] subscribe failed:', err);
    return NextResponse.json(
      {
        error: t('subscribeFailed', {
          reason: err instanceof Error ? err.message : '',
        }),
      },
      { status: 502 }
    );
  }

  const db = supabaseAdmin();
  const token = encrypt(pageToken);
  for (const channel of channels) {
    const row = {
      account_id: accountId,
      channel,
      page_id: page.id,
      page_name: page.name,
      ig_account_id:
        channel === 'instagram' ? page.instagram_business_account!.id : null,
      ig_username:
        channel === 'instagram'
          ? (page.instagram_business_account!.username ?? null)
          : null,
      access_token: token,
      connected_by: userId,
    };
    const { error } = await db
      .from('meta_channels')
      .upsert(row, { onConflict: 'account_id,channel' });
    if (error) {
      if (error.code === '23505') {
        return NextResponse.json(
          { error: t('linkedElsewhere') },
          { status: 409 }
        );
      }
      throw error;
    }
  }
  return NextResponse.json({
    ok: true,
    page: { id: page.id, name: page.name },
  });
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(
      `meta-channels:${ctx.userId}`,
      RATE_LIMITS.whatsappAdmin
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const action = body?.action;

    if (action === 'manual') {
      const channels = parseChannels(body?.channels);
      const pageToken =
        typeof body?.pageAccessToken === 'string'
          ? body.pageAccessToken.trim()
          : '';
      if (!channels || !isId(body?.pageId) || !pageToken) {
        return NextResponse.json({ error: t('invalidInput') }, { status: 400 });
      }
      let page;
      try {
        page = await getPage(body.pageId, pageToken);
      } catch (err) {
        return NextResponse.json(
          {
            error: t('tokenRejected', {
              reason: err instanceof GraphError ? err.message : '',
            }),
          },
          { status: 400 }
        );
      }
      return saveChannels(ctx.accountId, ctx.userId, page, pageToken, channels);
    }

    if (action !== 'pages' && action !== 'connect') {
      return NextResponse.json({ error: t('invalidInput') }, { status: 400 });
    }

    const creds = appCreds();
    if (!creds)
      return NextResponse.json(
        { error: t('fbLoginDisabled') },
        { status: 503 }
      );
    const shortToken =
      typeof body?.userAccessToken === 'string'
        ? body.userAccessToken.trim()
        : '';
    if (!shortToken || shortToken.length > 4096) {
      return NextResponse.json({ error: t('invalidInput') }, { status: 400 });
    }

    let pages;
    try {
      const longToken = await exchangeLongLivedUserToken(
        creds.appId,
        creds.appSecret,
        shortToken
      );
      pages = await listManagedPages(longToken);
    } catch (err) {
      console.error('[meta-channels] page listing failed:', err);
      return NextResponse.json({ error: t('loginFailed') }, { status: 502 });
    }

    if (action === 'pages') {
      return NextResponse.json({
        pages: pages.map((p) => ({
          id: p.id,
          name: p.name,
          instagram: p.instagram_business_account
            ? {
                id: p.instagram_business_account.id,
                username: p.instagram_business_account.username ?? null,
              }
            : null,
        })),
      });
    }

    const channels = parseChannels(body?.channels);
    if (!channels || !isId(body?.pageId)) {
      return NextResponse.json({ error: t('invalidInput') }, { status: 400 });
    }
    const page = pages.find((p) => p.id === body.pageId);
    if (!page)
      return NextResponse.json({ error: t('pageNotFound') }, { status: 404 });
    return saveChannels(
      ctx.accountId,
      ctx.userId,
      page,
      page.access_token,
      channels
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const channel = new URL(request.url).searchParams.get('channel');
    if (!CHANNELS.includes(channel as MetaChannel)) {
      return NextResponse.json({ error: t('invalidInput') }, { status: 400 });
    }
    const { error } = await supabaseAdmin()
      .from('meta_channels')
      .delete()
      .eq('account_id', ctx.accountId)
      .eq('channel', channel);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
