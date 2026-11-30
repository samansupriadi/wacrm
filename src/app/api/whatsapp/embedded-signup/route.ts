// ============================================================
// POST /api/whatsapp/embedded-signup
//
// Body: { code, phone_number_id, waba_id } from Meta's Embedded Signup
// popup. Admin+. Exchanges the code for a token, then delegates to the
// regular POST /api/whatsapp/config handler so every check it makes
// (number ownership across tenants, number ↔ WABA match, encryption,
// subscribed_apps, /register) applies unchanged.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { getT } from '@/lib/i18n/translate';
import {
  embeddedSignupServerConfig,
  exchangeCodeForToken,
  generateRegistrationPin,
  isMetaId,
} from '@/lib/whatsapp/embedded-signup';
import { POST as saveWhatsAppConfig } from '../config/route';

const t = getT('Api');

export async function POST(request: Request) {
  try {
    const { userId } = await requireRole('admin');

    const limit = checkRateLimit(
      `whatsapp-es:${userId}`,
      RATE_LIMITS.whatsappAdmin
    );
    if (!limit.success) return rateLimitResponse(limit);

    const cfg = embeddedSignupServerConfig();
    if (!cfg) {
      return NextResponse.json(
        { error: t('embeddedSignup.notConfigured') },
        { status: 503 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      code?: unknown;
      phone_number_id?: unknown;
      waba_id?: unknown;
    } | null;
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!code || code.length > 2048) {
      return NextResponse.json(
        { error: t('embeddedSignup.missingCode') },
        { status: 400 }
      );
    }
    if (!isMetaId(body?.phone_number_id) || !isMetaId(body?.waba_id)) {
      return NextResponse.json(
        { error: t('embeddedSignup.missingIds') },
        { status: 400 }
      );
    }

    let accessToken: string;
    try {
      accessToken = await exchangeCodeForToken(cfg, code);
    } catch (err) {
      console.error('[embedded-signup] code exchange failed:', err);
      return NextResponse.json(
        { error: t('embeddedSignup.exchangeFailed') },
        { status: 502 }
      );
    }

    const pin = generateRegistrationPin();
    const saveRequest = new Request(
      new URL('/api/whatsapp/config', request.url),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone_number_id: body.phone_number_id,
          waba_id: body.waba_id,
          access_token: accessToken,
          pin,
        }),
      }
    );
    const saved = await saveWhatsAppConfig(saveRequest);
    const result = (await saved.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    // Hand the PIN back only when /register actually set it — it is now
    // the number's two-step verification PIN and the admin should keep it.
    return NextResponse.json(
      result.registered === true ? { ...result, pin } : result,
      { status: saved.status }
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
