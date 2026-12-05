// ============================================================
// Outbound Instagram / Messenger messages — the non-WhatsApp branch of
// sendMessageToConversation (src/lib/whatsapp/send-message.ts), so the
// inbox, public API and every other caller get it for free.
//
// Supported: text, image, video, audio, document. WhatsApp-only kinds
// (template, interactive) are refused with a clear 400. Meta's own
// 24-hour standard-messaging window applies; Graph errors surface as
// `meta_error` (502) with Meta's message.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { decrypt } from '@/lib/whatsapp/encryption';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  SendMessageError,
  type SendMessageParams,
  type SendMessageResult,
} from '@/lib/whatsapp/send-message';
import {
  sendPageMessage,
  type MetaChannel,
  type OutgoingMessage,
} from './graph';

interface ConversationWithContact {
  id: string;
  channel: MetaChannel;
  contact: {
    id: string;
    ig_user_id?: string | null;
    fb_psid?: string | null;
  } | null;
}

export function toOutgoing(
  params: Pick<SendMessageParams, 'messageType' | 'contentText' | 'mediaUrl'>
): OutgoingMessage {
  const { messageType, contentText, mediaUrl } = params;
  if (messageType === 'text') {
    const text = (contentText ?? '').trim();
    if (!text)
      throw new SendMessageError(
        'bad_request',
        'content_text is required',
        400
      );
    return { kind: 'text', text };
  }
  if (
    messageType === 'image' ||
    messageType === 'video' ||
    messageType === 'audio' ||
    messageType === 'document'
  ) {
    if (!mediaUrl)
      throw new SendMessageError('bad_request', 'media_url is required', 400);
    return {
      kind: messageType === 'document' ? 'file' : messageType,
      url: mediaUrl,
    };
  }
  throw new SendMessageError(
    'unsupported_for_channel',
    `"${messageType}" messages are only available on WhatsApp`,
    400
  );
}

export async function sendViaMetaChannel(
  db: SupabaseClient,
  accountId: string,
  conversation: ConversationWithContact,
  params: SendMessageParams
): Promise<SendMessageResult> {
  const outgoing = toOutgoing(params);
  const recipientId =
    conversation.channel === 'instagram'
      ? conversation.contact?.ig_user_id
      : conversation.contact?.fb_psid;
  if (!recipientId) {
    throw new SendMessageError(
      'bad_request',
      `Contact has no ${conversation.channel} id`,
      400
    );
  }

  // Token is read with the service role: tenants can't select it.
  const { data: ch } = await supabaseAdmin()
    .from('meta_channels')
    .select('access_token')
    .eq('account_id', accountId)
    .eq('channel', conversation.channel)
    .maybeSingle();
  if (!ch) {
    throw new SendMessageError(
      'channel_not_configured',
      `${conversation.channel} is not connected`,
      400
    );
  }

  let pageToken: string;
  try {
    pageToken = decrypt((ch as { access_token: string }).access_token);
  } catch {
    // ENCRYPTION_KEY changed or the row was written by hand.
    throw new SendMessageError(
      'channel_not_configured',
      `The ${conversation.channel} connection is no longer valid — reconnect it in Settings → Instagram & Messenger`,
      400
    );
  }

  let mid: string;
  try {
    mid = await sendPageMessage(pageToken, recipientId, outgoing);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unknown Graph API error';
    throw new SendMessageError('meta_error', `Meta API error: ${message}`, 502);
  }

  const text =
    outgoing.kind === 'text' ? outgoing.text : (params.contentText ?? null);
  const { data: row, error } = await db
    .from('messages')
    .insert({
      conversation_id: conversation.id,
      sender_type: 'agent',
      sender_id: params.senderId ?? null,
      content_type: params.messageType,
      content_text: text,
      media_url: outgoing.kind === 'text' ? null : outgoing.url,
      message_id: mid,
      status: 'sent',
    })
    .select('id')
    .single();
  if (error || !row) {
    throw new SendMessageError(
      'db_error',
      `Message sent to Meta but failed to save to DB: ${error?.message}`,
      500
    );
  }

  await db
    .from('conversations')
    .update({
      last_message_text: text || `[${params.messageType}]`,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversation.id);

  return { messageId: (row as { id: string }).id, whatsappMessageId: mid };
}
