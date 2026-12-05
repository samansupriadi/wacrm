// ============================================================
// Pure parser for Messenger / Instagram webhook payloads.
//
// Payload shape (both products):
//   { object: 'page' | 'instagram',
//     entry: [{ id: <page id | ig account id>, time,
//               messaging: [{ sender: {id}, recipient: {id}, timestamp,
//                             message?: { mid, text?, attachments?, is_echo? } }] }] }
//
// Only customer-sent messages become events; echoes (our own sends),
// reads, deliveries and postbacks without text are ignored.
// ============================================================

import type { MetaChannel } from './graph';

export type InboundContentType =
  'text' | 'image' | 'video' | 'audio' | 'document';

export interface InboundMetaMessage {
  channel: MetaChannel;
  /** Page id (Messenger) or Instagram professional account id. */
  channelAccountId: string;
  senderId: string;
  mid: string;
  timestamp: number;
  contentType: InboundContentType;
  text: string | null;
  mediaUrl: string | null;
}

type RawAttachment = {
  type?: string;
  payload?: { url?: string; title?: string } | null;
};
type RawEvent = {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    attachments?: RawAttachment[];
    is_echo?: boolean;
    is_deleted?: boolean;
  };
  postback?: { mid?: string; title?: string; payload?: string };
};

const ATTACHMENT_TYPES: Record<string, InboundContentType> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  file: 'document',
};

export function parseMetaWebhook(body: unknown): InboundMetaMessage[] {
  if (!body || typeof body !== 'object') return [];
  const { object, entry } = body as { object?: unknown; entry?: unknown };
  const channel: MetaChannel | null =
    object === 'page'
      ? 'messenger'
      : object === 'instagram'
        ? 'instagram'
        : null;
  if (!channel || !Array.isArray(entry)) return [];

  const out: InboundMetaMessage[] = [];
  for (const raw of entry as { id?: unknown; messaging?: unknown }[]) {
    if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.messaging))
      continue;
    const e = { id: raw.id, messaging: raw.messaging as RawEvent[] };
    for (const ev of e.messaging) {
      const senderId = ev?.sender?.id;
      if (typeof senderId !== 'string' || senderId === e.id) continue; // our own account
      const ts = typeof ev.timestamp === 'number' ? ev.timestamp : Date.now();

      // Postback (button tap) — surface its title as text.
      if (ev.postback && !ev.message) {
        if (ev.postback.mid && ev.postback.title) {
          out.push({
            channel,
            channelAccountId: e.id,
            senderId,
            mid: ev.postback.mid,
            timestamp: ts,
            contentType: 'text',
            text: ev.postback.title,
            mediaUrl: null,
          });
        }
        continue;
      }

      const m = ev.message;
      if (!m || m.is_echo || m.is_deleted || typeof m.mid !== 'string')
        continue;

      const attachments = Array.isArray(m.attachments) ? m.attachments : [];
      if (attachments.length === 0) {
        if (typeof m.text === 'string' && m.text.length > 0) {
          out.push({
            channel,
            channelAccountId: e.id,
            senderId,
            mid: m.mid,
            timestamp: ts,
            contentType: 'text',
            text: m.text,
            mediaUrl: null,
          });
        }
        continue;
      }

      // One event per attachment; the text (if any) rides on the first.
      attachments.forEach((a, i) => {
        const kind = a?.type ? ATTACHMENT_TYPES[a.type] : undefined;
        const url = a?.payload?.url ?? null;
        out.push({
          channel,
          channelAccountId: e.id,
          senderId,
          mid: i === 0 ? m.mid! : `${m.mid}#${i}`,
          timestamp: ts,
          contentType: kind && url ? kind : 'text',
          text:
            kind && url
              ? i === 0
                ? (m.text ?? null)
                : null
              : `[${a?.type ?? 'attachment'}]${url ? ` ${url}` : ''}`,
          mediaUrl: kind && url ? url : null,
        });
      });
    }
  }
  return out;
}
