// ============================================================
// /api/social/accounts — destinations for social publishing.
//
//   GET    — connected accounts (no tokens) + whether Facebook Login works
//   POST   { action: 'pages', userAccessToken }
//            → Pages the user manages, with their Instagram account
//   POST   { action: 'connect', userAccessToken, pageId, platforms[] }
//            → save the Page (facebook) and/or its Instagram account;
//              the Page token comes from a long-lived user token, so it
//              doesn't expire
//   POST   { action: 'telegram', botToken, chat }
//            → a channel/group the bot can post in
//   DELETE ?id=<social account id>
// Reading: any member. Changing: admin+.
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
  listManagedPages,
  subscribePage,
} from '@/lib/meta-channels/graph';
import { inspectTelegramChat, PublishError } from '@/lib/social/platforms';
import { listAccounts } from '@/lib/social/posts';
import { isTelegramBotToken, normalizeTelegramChat } from '@/lib/social/types';

const t = getT('Social.errors');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export async function GET() {
  try {
    const ctx = await requireRole('viewer');
    return NextResponse.json({
      accounts: await listAccounts(supabaseAdmin(), ctx.accountId),
      fbLoginEnabled: appCreds() !== null,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(
      `social-accounts:${ctx.userId}`,
      RATE_LIMITS.whatsappAdmin
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const action = body?.action;
    const db = supabaseAdmin();

    if (action === 'telegram') {
      const botToken =
        typeof body?.botToken === 'string' ? body.botToken.trim() : '';
      const chat = normalizeTelegramChat(body?.chat);
      if (!isTelegramBotToken(botToken) || !chat) {
        return NextResponse.json(
          { error: t('telegramInvalid') },
          { status: 400 }
        );
      }
      let info;
      try {
        info = await inspectTelegramChat(botToken, chat);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        return NextResponse.json(
          {
            error:
              msg === 'BOT_NOT_ADMIN'
                ? t('telegramNotAdmin')
                : t('telegramFailed', { reason: msg }),
          },
          { status: 400 }
        );
      }
      const { error } = await db.from('social_accounts').upsert(
        {
          account_id: ctx.accountId,
          platform: 'telegram',
          external_id: info.id,
          name: info.title,
          username: info.username,
          access_token: encrypt(botToken),
          connected_by: ctx.userId,
        },
        { onConflict: 'account_id,platform,external_id' }
      );
      if (error) throw error;
      return NextResponse.json({ ok: true, name: info.title });
    }

    const creds = appCreds();
    const userToken =
      typeof body?.userAccessToken === 'string' ? body.userAccessToken : '';
    if (action !== 'pages' && action !== 'connect') {
      return NextResponse.json({ error: t('badRequest') }, { status: 400 });
    }
    if (!creds)
      return NextResponse.json(
        { error: t('fbNotConfigured') },
        { status: 400 }
      );
    if (!userToken)
      return NextResponse.json({ error: t('badRequest') }, { status: 400 });

    let longToken: string;
    let pages;
    try {
      longToken = await exchangeLongLivedUserToken(
        creds.appId,
        creds.appSecret,
        userToken
      );
      pages = await listManagedPages(longToken);
    } catch (err) {
      return NextResponse.json(
        {
          error: t('fbFailed', {
            reason:
              err instanceof PublishError || err instanceof Error
                ? err.message
                : '',
          }),
        },
        { status: 502 }
      );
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

    const pageId = typeof body?.pageId === 'string' ? body.pageId : '';
    const platforms = Array.isArray(body?.platforms) ? body.platforms : [];
    const page = pages.find((p) => p.id === pageId);
    if (!page)
      return NextResponse.json({ error: t('pageNotFound') }, { status: 404 });
    const wantFb = platforms.includes('facebook');
    const wantIg = platforms.includes('instagram');
    if (!wantFb && !wantIg)
      return NextResponse.json({ error: t('badRequest') }, { status: 400 });
    if (wantIg && !page.instagram_business_account?.id) {
      return NextResponse.json({ error: t('noInstagram') }, { status: 400 });
    }

    const token = encrypt(page.access_token);
    const rows = [];
    if (wantFb) {
      rows.push({
        account_id: ctx.accountId,
        platform: 'facebook',
        external_id: page.id,
        name: page.name,
        username: null,
        page_id: page.id,
        access_token: token,
        connected_by: ctx.userId,
      });
    }
    if (wantIg) {
      const ig = page.instagram_business_account!;
      rows.push({
        account_id: ctx.accountId,
        platform: 'instagram',
        external_id: ig.id,
        name: ig.username ?? page.name,
        username: ig.username ?? null,
        page_id: page.id,
        access_token: token,
        connected_by: ctx.userId,
      });
    }
    const { error } = await db
      .from('social_accounts')
      .upsert(rows, { onConflict: 'account_id,platform,external_id' });
    if (error) throw error;
    // Real-time comments (Page `feed`, Instagram `comments`) need the
    // app subscribed to the Page. Best-effort: publishing works without.
    let webhook = true;
    try {
      await subscribePage(page.id, page.access_token);
    } catch (err) {
      webhook = false;
      console.warn('[social] page webhook subscription failed:', err);
    }
    return NextResponse.json({ ok: true, webhook });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const id = new URL(request.url).searchParams.get('id') ?? '';
    if (!UUID.test(id))
      return NextResponse.json({ error: t('badRequest') }, { status: 400 });
    const { error } = await supabaseAdmin()
      .from('social_accounts')
      .delete()
      .eq('account_id', ctx.accountId)
      .eq('id', id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
