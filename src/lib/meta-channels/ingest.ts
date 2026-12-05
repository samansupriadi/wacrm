// ============================================================
// Persist an inbound Instagram / Messenger message.
//
// Mirrors the WhatsApp webhook's guarantees:
//   - idempotent: upsert on (conversation_id, message_id) — Meta retries
//     and replays never create a second row or a second unread bump
//   - atomic unread bump via bump_conversation_on_inbound (migration 037)
//   - a closed conversation re-opens when the customer writes again
// Contacts / conversations are found-or-created per channel identity,
// with the partial unique indexes from migration 066 as the backstop.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { decrypt } from '@/lib/whatsapp/encryption';
import { reopenClosedConversation } from '@/lib/conversations/reopen';
import { fetchSenderProfile, type MetaChannel } from './graph';
import type { InboundMetaMessage } from './parse';

export interface MetaChannelRow {
  id: string;
  account_id: string;
  channel: MetaChannel;
  page_id: string;
  ig_account_id: string | null;
  access_token: string;
  connected_by: string | null;
}

const isUniqueViolation = (e: { code?: string } | null) => e?.code === '23505';

/** Resolve the connected channel a webhook entry belongs to. */
export async function findChannelForEvent(
  db: SupabaseClient,
  ev: Pick<InboundMetaMessage, 'channel' | 'channelAccountId'>
): Promise<MetaChannelRow | null> {
  const col = ev.channel === 'instagram' ? 'ig_account_id' : 'page_id';
  const { data } = await db
    .from('meta_channels')
    .select(
      'id, account_id, channel, page_id, ig_account_id, access_token, connected_by'
    )
    .eq('channel', ev.channel)
    .eq(col, ev.channelAccountId)
    .maybeSingle();
  return (data as MetaChannelRow | null) ?? null;
}

async function ownerUserId(
  db: SupabaseClient,
  ch: MetaChannelRow
): Promise<string | null> {
  if (ch.connected_by) return ch.connected_by;
  const { data } = await db
    .from('accounts')
    .select('owner_user_id')
    .eq('id', ch.account_id)
    .maybeSingle();
  return (data as { owner_user_id?: string } | null)?.owner_user_id ?? null;
}

async function findOrCreateContact(
  db: SupabaseClient,
  ch: MetaChannelRow,
  senderId: string,
  userId: string
): Promise<string | null> {
  const idCol = ch.channel === 'instagram' ? 'ig_user_id' : 'fb_psid';
  const lookup = async () => {
    const { data } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', ch.account_id)
      .eq(idCol, senderId)
      .maybeSingle();
    return (data as { id: string } | null)?.id ?? null;
  };
  const existing = await lookup();
  if (existing) return existing;

  let token: string | null = null;
  try {
    token = decrypt(ch.access_token);
  } catch {
    token = null;
  }
  const profile = token
    ? await fetchSenderProfile(ch.channel, senderId, token)
    : { name: null, username: null, avatarUrl: null };

  const { data, error } = await db
    .from('contacts')
    .insert({
      account_id: ch.account_id,
      user_id: userId,
      phone: '',
      name: profile.name ?? (profile.username ? `@${profile.username}` : null),
      avatar_url: profile.avatarUrl,
      [idCol]: senderId,
      ...(ch.channel === 'instagram' && profile.username
        ? { ig_username: profile.username }
        : {}),
    })
    .select('id')
    .single();
  if (error) {
    if (isUniqueViolation(error)) return lookup(); // concurrent insert won
    console.error('[meta-channels] contact insert failed:', error.message);
    return null;
  }
  return (data as { id: string }).id;
}

async function findOrCreateConversation(
  db: SupabaseClient,
  ch: MetaChannelRow,
  contactId: string,
  userId: string
): Promise<{ id: string; status: string | null } | null> {
  const lookup = async () => {
    const { data } = await db
      .from('conversations')
      .select('id, status')
      .eq('account_id', ch.account_id)
      .eq('contact_id', contactId)
      .maybeSingle();
    return (data as { id: string; status: string | null } | null) ?? null;
  };
  const existing = await lookup();
  if (existing) return existing;
  const { data, error } = await db
    .from('conversations')
    .insert({
      account_id: ch.account_id,
      user_id: userId,
      contact_id: contactId,
      channel: ch.channel,
      status: 'open',
    })
    .select('id, status')
    .single();
  if (error) {
    if (isUniqueViolation(error)) return lookup();
    console.error('[meta-channels] conversation insert failed:', error.message);
    return null;
  }
  return data as { id: string; status: string | null };
}

export type IngestOutcome = 'stored' | 'duplicate' | 'no_channel' | 'error';

export async function ingestMetaMessage(
  db: SupabaseClient,
  ev: InboundMetaMessage
): Promise<IngestOutcome> {
  const ch = await findChannelForEvent(db, ev);
  if (!ch) return 'no_channel';

  const userId = await ownerUserId(db, ch);
  if (!userId) return 'error';

  const contactId = await findOrCreateContact(db, ch, ev.senderId, userId);
  if (!contactId) return 'error';
  const conversation = await findOrCreateConversation(
    db,
    ch,
    contactId,
    userId
  );
  if (!conversation) return 'error';

  const { data: inserted, error } = await db
    .from('messages')
    .upsert(
      {
        conversation_id: conversation.id,
        sender_type: 'customer',
        content_type: ev.contentType,
        content_text: ev.text,
        media_url: ev.mediaUrl,
        message_id: ev.mid,
        status: 'delivered',
        created_at: new Date(ev.timestamp).toISOString(),
      },
      { onConflict: 'conversation_id,message_id', ignoreDuplicates: true }
    )
    .select('id');
  if (error) {
    console.error('[meta-channels] message insert failed:', error.message);
    return 'error';
  }
  if (!inserted || inserted.length === 0) return 'duplicate';

  const preview = ev.text || `[${ev.contentType}]`;
  const { error: bumpErr } = await db.rpc('bump_conversation_on_inbound', {
    p_conversation_id: conversation.id,
    p_last_message_text: preview,
  });
  if (bumpErr)
    console.error('[meta-channels] unread bump failed:', bumpErr.message);
  await reopenClosedConversation(db, conversation);
  return 'stored';
}
