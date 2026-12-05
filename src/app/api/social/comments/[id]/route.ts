// ============================================================
// POST /api/social/comments/:id — act on one comment (agent+).
//
//   { action: 'reply', message }   reply as the Page / IG account
//   { action: 'hide' | 'unhide' }  hide from the public post
//   { action: 'done' | 'reopen' }  inbox state only
//   { action: 'suggest' }          AI-drafted reply → { reply }
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { aiGuard, suspendedGuard } from '@/lib/billing/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { loadAiConfig } from '@/lib/ai/config';
import { generateReply } from '@/lib/ai/generate';
import { logAiUsage } from '@/lib/ai/usage';
import { AiError } from '@/lib/ai/types';
import { getT } from '@/lib/i18n/translate';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { replyToComment, setCommentHidden } from '@/lib/social/engage';
import { decrypt } from '@/lib/whatsapp/encryption';

const t = getT('Social.errors');

const SUGGEST_SYSTEM = `You reply to comments on a business's social media posts.
Reply in the commenter's language. One short, friendly, ready-to-post reply
(1–3 sentences), no quotes, no options, no hashtags. Answer questions only
with facts from the business context or the post; otherwise invite them to
message the business. Never invent prices, stock or promises.`;

const MAX_REPLY = 2000;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const ctx = await requireRole('agent');
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const action = body?.action;
    const db = supabaseAdmin();

    const { data: c } = await db
      .from('social_comments')
      .select(
        'id, social_account_id, platform, external_id, author_name, text, is_own, social_posts(caption)'
      )
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!c || c.is_own) {
      return NextResponse.json(
        { error: t('commentNotFound') },
        { status: 404 }
      );
    }

    if (action === 'done' || action === 'reopen') {
      await db
        .from('social_comments')
        .update({ status: action === 'done' ? 'done' : 'new' })
        .eq('id', c.id);
      return NextResponse.json({ ok: true });
    }

    const caption =
      (c.social_posts as unknown as { caption?: string } | null)?.caption ?? '';

    if (action === 'suggest') {
      const blocked = await aiGuard(ctx.accountId);
      if (blocked) return blocked;
      const lim = checkRateLimit(`ai-draft:${ctx.userId}`, RATE_LIMITS.aiDraft);
      if (!lim.success) return rateLimitResponse(lim);
      const config = await loadAiConfig(ctx.supabase, ctx.accountId, {
        requireActive: false,
      }).catch(() => {
        throw new AiError(t('aiKeyUnreadable'), {
          code: 'key_decrypt_failed',
          status: 400,
        });
      });
      if (!config) {
        return NextResponse.json(
          { error: t('aiNotConfigured'), code: 'ai_not_configured' },
          { status: 400 }
        );
      }
      const prompt = [
        config.systemPrompt ? `Business context:\n${config.systemPrompt}` : '',
        `Post caption:\n${caption.slice(0, 2000)}`,
        `Comment by ${c.author_name || 'a follower'}:\n${String(c.text).slice(0, 2000)}`,
      ]
        .filter(Boolean)
        .join('\n\n');
      const { text, usage } = await generateReply({
        config,
        systemPrompt: SUGGEST_SYSTEM,
        messages: [{ role: 'user', content: prompt }],
      });
      void logAiUsage(db, {
        accountId: ctx.accountId,
        conversationId: null,
        mode: 'draft',
        provider: config.provider,
        model: config.model,
        usage,
      }).catch(() => {});
      return NextResponse.json({ reply: text.trim().slice(0, MAX_REPLY) });
    }

    if (action !== 'reply' && action !== 'hide' && action !== 'unhide') {
      return NextResponse.json({ error: 'Bad request' }, { status: 400 });
    }
    const blocked = await suspendedGuard(ctx.accountId);
    if (blocked) return blocked;
    const lim = checkRateLimit(
      `social-engage:${ctx.userId}`,
      RATE_LIMITS.socialEngage
    );
    if (!lim.success) return rateLimitResponse(lim);

    const { data: acc } = await db
      .from('social_accounts')
      .select('id, access_token, name, username, platform')
      .eq('id', c.social_account_id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!acc) {
      return NextResponse.json(
        { error: t('accountDisconnected') },
        { status: 409 }
      );
    }
    const token = decrypt(acc.access_token as string);
    const platform = c.platform as 'facebook' | 'instagram';

    try {
      if (action === 'reply') {
        const message =
          typeof body?.message === 'string' ? body.message.trim() : '';
        if (!message || message.length > MAX_REPLY) {
          return NextResponse.json(
            { error: t('replyInvalid') },
            { status: 400 }
          );
        }
        const newId = await replyToComment(
          platform,
          c.external_id as string,
          token,
          message
        );
        const now = new Date().toISOString();
        const { data: parent } = await db
          .from('social_comments')
          .update({ status: 'done', replied_by: ctx.userId, replied_at: now })
          .eq('id', c.id)
          .select('account_id, result_id, post_id')
          .single();
        await db.from('social_comments').upsert(
          {
            account_id: parent?.account_id ?? ctx.accountId,
            social_account_id: acc.id,
            result_id: parent?.result_id ?? null,
            post_id: parent?.post_id ?? null,
            platform,
            external_id: newId.slice(0, 100),
            parent_external_id: c.external_id,
            author_name:
              platform === 'instagram' && acc.username
                ? (acc.username as string)
                : ((acc.name as string) ?? ''),
            text: message,
            commented_at: now,
            is_own: true,
            status: 'done',
            replied_by: ctx.userId,
            replied_at: now,
          },
          { onConflict: 'social_account_id,external_id' }
        );
        return NextResponse.json({ ok: true, id: newId });
      }

      await setCommentHidden(
        platform,
        c.external_id as string,
        token,
        action === 'hide'
      );
      await db
        .from('social_comments')
        .update({ is_hidden: action === 'hide' })
        .eq('id', c.id);
      return NextResponse.json({ ok: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return NextResponse.json(
        { error: t('metaRejected', { message: msg.slice(0, 300) }) },
        { status: 502 }
      );
    }
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status ?? 502 }
      );
    }
    return toErrorResponse(err);
  }
}
