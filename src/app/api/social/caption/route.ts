// ============================================================
// POST /api/social/caption — write a caption with the account's AI
// (bring-your-own key, Agen AI settings). agent+.
//
// Body: { brief, platforms?: string[], tone?: string, current?: string }
// Returns: { caption }
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { aiGuard } from '@/lib/billing/server';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { loadAiConfig } from '@/lib/ai/config';
import { generateReply } from '@/lib/ai/generate';
import { logAiUsage } from '@/lib/ai/usage';
import { supabaseAdmin } from '@/lib/ai/admin-client';
import { AiError } from '@/lib/ai/types';
import { getT } from '@/lib/i18n/translate';

const t = getT('Social.errors');

const SYSTEM = `You write social media captions for a business.
Write in the same language as the brief (Indonesian if unsure).
Rules: one ready-to-post caption only — no options, no explanations, no
quotes around it. Open with a hook, keep paragraphs short, end with a
clear call to action, add 3–8 relevant hashtags at the end. Use emoji
sparingly. Never invent prices, dates, discounts or claims that are not
in the brief or the business context.`;

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    const blocked = await aiGuard(accountId);
    if (blocked) return blocked;
    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft);
    if (!userLimit.success) return rateLimitResponse(userLimit);

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const brief =
      typeof body?.brief === 'string' ? body.brief.trim().slice(0, 2000) : '';
    const current =
      typeof body?.current === 'string'
        ? body.current.trim().slice(0, 3000)
        : '';
    const tone =
      typeof body?.tone === 'string' ? body.tone.trim().slice(0, 60) : '';
    const platforms = Array.isArray(body?.platforms)
      ? body.platforms
          .filter((p): p is string => typeof p === 'string')
          .slice(0, 3)
      : [];
    if (!brief && !current) {
      return NextResponse.json(
        { error: t('captionBriefRequired') },
        { status: 400 }
      );
    }

    const config = await loadAiConfig(supabase, accountId, {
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

    const parts = [
      config.systemPrompt ? `Business context:\n${config.systemPrompt}` : '',
      platforms.length
        ? `Platforms: ${platforms.join(', ')} (Instagram max 2200 characters).`
        : '',
      tone ? `Tone: ${tone}` : '',
      brief ? `Brief:\n${brief}` : '',
      current ? `Improve this draft instead of starting over:\n${current}` : '',
    ].filter(Boolean);

    const { text, usage } = await generateReply({
      config,
      systemPrompt: SYSTEM,
      messages: [{ role: 'user', content: parts.join('\n\n') }],
    });

    void logAiUsage(supabaseAdmin(), {
      accountId,
      conversationId: null,
      mode: 'draft',
      provider: config.provider,
      model: config.model,
      usage,
    }).catch(() => {});

    return NextResponse.json({ caption: text.trim().slice(0, 5000) });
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
