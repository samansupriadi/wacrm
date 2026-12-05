// ============================================================
// /api/social/feed — the latest posts of a connected Facebook Page or
// Instagram account, wherever they were published (live from Meta).
//
//   GET  ?accountId=<social account id>        any member
//   POST { accountId, objectId, caption?, permalink? }
//        pull that post's comments into the Comments inbox (agent+)
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { runCommentRules } from '@/lib/social/comment-automation';
import {
  facebookComments,
  facebookFeed,
  instagramComments,
  instagramFeed,
} from '@/lib/social/engage';
import { storeComments } from '@/lib/social/engage-service';
import { decrypt } from '@/lib/whatsapp/encryption';

export const maxDuration = 60;

const t = getT('Social.errors');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadAccount(accountId: string, id: unknown) {
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const { data } = await supabaseAdmin()
    .from('social_accounts')
    .select('id, account_id, platform, external_id, username, access_token')
    .eq('id', id)
    .eq('account_id', accountId)
    .in('platform', ['facebook', 'instagram'])
    .maybeSingle();
  return data as {
    id: string;
    account_id: string;
    platform: 'facebook' | 'instagram';
    external_id: string;
    username: string | null;
    access_token: string;
  } | null;
}

const metaError = (err: unknown) =>
  NextResponse.json(
    {
      error: t('metaRejected', {
        message: (err instanceof Error ? err.message : String(err)).slice(
          0,
          300
        ),
      }),
    },
    { status: 502 }
  );

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('viewer');
    const acc = await loadAccount(
      ctx.accountId,
      new URL(request.url).searchParams.get('accountId')
    );
    if (!acc)
      return NextResponse.json(
        { error: t('accountDisconnected') },
        { status: 404 }
      );
    const lim = checkRateLimit(
      `social-feed:${ctx.accountId}`,
      RATE_LIMITS.socialEngage
    );
    if (!lim.success) return rateLimitResponse(lim);

    const token = decrypt(acc.access_token);
    let items;
    try {
      items =
        acc.platform === 'facebook'
          ? await facebookFeed(acc.external_id, token)
          : await instagramFeed(acc.external_id, token);
    } catch (err) {
      return metaError(err);
    }

    // Mark which ones were published from the app, and how many
    // comments are already in the inbox.
    const db = supabaseAdmin();
    const ids = items.map((i) => i.id);
    const [{ data: ours }, { data: stored }] = await Promise.all([
      ids.length
        ? db
            .from('social_post_results')
            .select('external_id')
            .eq('social_account_id', acc.id)
            .in('external_id', ids)
        : Promise.resolve({ data: [] }),
      ids.length
        ? db
            .from('social_comments')
            .select('object_id')
            .eq('social_account_id', acc.id)
            .eq('is_own', false)
            .in('object_id', ids)
        : Promise.resolve({ data: [] }),
    ]);
    const ourSet = new Set((ours ?? []).map((r) => r.external_id as string));
    const inbox: Record<string, number> = {};
    for (const r of stored ?? []) {
      const k = r.object_id as string;
      inbox[k] = (inbox[k] ?? 0) + 1;
    }
    return NextResponse.json({
      items: items.map((i) => ({
        ...i,
        fromApp: ourSet.has(i.id),
        inInbox: inbox[i.id] ?? 0,
      })),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent');
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const acc = await loadAccount(ctx.accountId, body?.accountId);
    const objectId =
      typeof body?.objectId === 'string' &&
      /^[0-9_]{1,100}$/.test(body.objectId)
        ? body.objectId
        : null;
    if (!acc || !objectId)
      return NextResponse.json({ error: t('badRequest') }, { status: 400 });
    const lim = checkRateLimit(
      `social-sync:${ctx.accountId}`,
      RATE_LIMITS.socialSync
    );
    if (!lim.success) return rateLimitResponse(lim);

    const token = decrypt(acc.access_token);
    let comments;
    try {
      comments =
        acc.platform === 'facebook'
          ? await facebookComments(objectId, acc.external_id, token)
          : await instagramComments(
              objectId,
              acc.external_id,
              acc.username,
              token
            );
    } catch (err) {
      return metaError(err);
    }

    const db = supabaseAdmin();
    const { data: result } = await db
      .from('social_post_results')
      .select('id, post_id')
      .eq('social_account_id', acc.id)
      .eq('external_id', objectId)
      .limit(1)
      .maybeSingle();
    const ids = await storeComments(
      db,
      {
        account_id: acc.account_id,
        social_account_id: acc.id,
        platform: acc.platform,
        result_id: (result?.id as string | undefined) ?? null,
        post_id: (result?.post_id as string | undefined) ?? null,
        object_id: objectId,
        object_caption:
          typeof body?.caption === 'string' ? body.caption.slice(0, 500) : null,
        object_permalink:
          typeof body?.permalink === 'string' &&
          /^https:\/\/(www\.)?(facebook|instagram)\.com\//.test(body.permalink)
            ? body.permalink
            : null,
      },
      comments
    );
    if (ids.length) await runCommentRules(db, { ids });
    return NextResponse.json({
      pulled: comments.filter((c) => !c.isOwn).length,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
