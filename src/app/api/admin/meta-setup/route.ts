// ============================================================
// GET /api/admin/meta-setup — everything the platform operator needs
// to finish the one-time Meta App setup, in one place:
//   - the exact values to paste into Meta (callback URLs, verify token,
//     app domain, policy URLs)
//   - which server settings are present (never their values, except the
//     verify token, which the operator must copy into Meta)
//   - the last webhook-delivered message per channel, as proof the
//     webhooks actually reach this server
// Platform admin only.
// ============================================================

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { requirePlatformAdmin } from '@/lib/billing/platform-admin';
import { supabaseAdmin } from '@/lib/flows/admin-client';

function siteOrigin(request: Request): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  return new URL(request.url).origin;
}

const present = (v: string | undefined) =>
  Boolean(v && v.trim() && v.trim() !== 'isi-nanti');

async function lastInbound(channels: string[]): Promise<string | null> {
  const { data } = await supabaseAdmin()
    .from('messages')
    .select('created_at, conversations!inner(channel)')
    .eq('sender_type', 'customer')
    .in('conversations.channel', channels)
    .order('created_at', { ascending: false })
    .limit(1);
  return (data?.[0] as { created_at?: string } | undefined)?.created_at ?? null;
}

export async function GET(request: Request) {
  try {
    await requirePlatformAdmin();
    const origin = siteOrigin(request);
    const appId =
      (
        process.env.NEXT_PUBLIC_META_APP_ID ??
        process.env.META_APP_ID ??
        ''
      ).trim() || null;

    const db = supabaseAdmin();
    const [waInbound, socialInbound, waConfigs, metaChannels] =
      await Promise.all([
        lastInbound(['whatsapp']),
        lastInbound(['instagram', 'messenger']),
        db.from('whatsapp_config').select('id', { count: 'exact', head: true }),
        db.from('meta_channels').select('id', { count: 'exact', head: true }),
      ]);

    return NextResponse.json({
      appId,
      values: {
        appDomain: new URL(origin).hostname,
        siteUrl: origin,
        whatsappWebhook: `${origin}/api/whatsapp/webhook`,
        metaWebhook: `${origin}/api/meta/webhook`,
        privacyUrl: `${origin}/privacy`,
        termsUrl: `${origin}/terms`,
        dataDeletionUrl: `${origin}/privacy#hapus-data`,
        verifyToken: present(process.env.META_WEBHOOK_VERIFY_TOKEN)
          ? process.env.META_WEBHOOK_VERIFY_TOKEN!.trim()
          : null,
      },
      checks: {
        appSecret: present(process.env.META_APP_SECRET),
        verifyToken: present(process.env.META_WEBHOOK_VERIFY_TOKEN),
        appId: appId !== null,
        embeddedSignup: present(
          process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID
        ),
        siteUrl: present(process.env.NEXT_PUBLIC_SITE_URL),
      },
      activity: {
        lastWhatsAppInbound: waInbound,
        lastSocialInbound: socialInbound,
        whatsappAccounts: waConfigs.count ?? 0,
        socialChannels: metaChannels.count ?? 0,
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
