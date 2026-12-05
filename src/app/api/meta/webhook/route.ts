// ============================================================
// /api/meta/webhook — Instagram Direct + Facebook Messenger webhooks,
// and comments on Page posts / Instagram media (social inbox).
//
// Configure in the Meta App (the same app as WhatsApp):
//   Messenger → Webhooks: callback https://<host>/api/meta/webhook,
//     fields: messages, messaging_postbacks, feed
//   Instagram → Webhooks: same callback, fields: messages, comments
// Verify token: META_WEBHOOK_VERIFY_TOKEN. Deliveries are signed with
// the app secret (X-Hub-Signature-256), checked like the WhatsApp hook.
// ============================================================

import { NextResponse, after } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { readCappedBody } from '@/lib/whatsapp/webhook-body';
import {
  verifyMetaWebhookSignature,
  verifyTokenMatches,
} from '@/lib/whatsapp/webhook-signature';
import { parseMetaWebhook } from '@/lib/meta-channels/parse';
import { ingestMetaMessage } from '@/lib/meta-channels/ingest';
import { ingestCommentEvents } from '@/lib/social/comment-automation';
import { parseCommentEvents } from '@/lib/social/webhook';

export const maxDuration = 60;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('hub.mode');
  const challenge = searchParams.get('hub.challenge');
  const token = searchParams.get('hub.verify_token');
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim();
  if (
    mode !== 'subscribe' ||
    !challenge ||
    !token ||
    !expected ||
    !verifyTokenMatches(expected, token)
  ) {
    return NextResponse.json({ error: 'Verification failed' }, { status: 403 });
  }
  return new Response(challenge, {
    status: 200,
    headers: { 'Content-Type': 'text/plain' },
  });
}

export async function POST(request: Request) {
  const raw = await readCappedBody(request);
  if (raw === null)
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  if (
    !verifyMetaWebhookSignature(raw, request.headers.get('x-hub-signature-256'))
  ) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const events = parseMetaWebhook(body);
  const comments = parseCommentEvents(body);
  // Ack fast; persist after the response (same reasoning as the
  // WhatsApp webhook: Meta retries slow acks).
  after(async () => {
    const db = supabaseAdmin();
    for (const ev of events) {
      try {
        const outcome = await ingestMetaMessage(db, ev);
        if (outcome === 'no_channel') {
          console.info(
            '[meta-webhook] no connected channel for',
            ev.channel,
            ev.channelAccountId
          );
        }
      } catch (err) {
        console.error('[meta-webhook] ingest failed:', err);
      }
    }
    if (comments.length) {
      try {
        await ingestCommentEvents(db, comments);
      } catch (err) {
        console.error('[meta-webhook] comment ingest failed:', err);
      }
    }
  });

  return NextResponse.json({
    ok: true,
    events: events.length + comments.length,
  });
}
