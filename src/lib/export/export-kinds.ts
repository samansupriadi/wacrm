// ============================================================
// Reports → Exports (migration 074). Each kind maps raw rows (already
// filtered by RLS) to CSV cells. Column labels come from the caller's
// translator so the CSV header follows the UI language.
// ============================================================

import type { CsvValue } from './csv';

export const EXPORT_KINDS = [
  'conversations',
  'messages',
  'broadcast_recipients',
  'sla_sessions',
  'csat',
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export function isExportKind(value: string): value is ExportKind {
  return (EXPORT_KINDS as readonly string[]).includes(value);
}

export type ContactRef = { name: string | null; phone: string | null } | null;

/** Phone formatter; the export page passes the contact mask (migration 075). */
export type PhoneFormat = (phone: string | null | undefined) => string;
const plainPhone: PhoneFormat = (p) => p ?? '';

/** PostgREST may type a to-one embed as an array; take the first. */
export function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** "2026-12-09 14:05" in the browser's time zone; '' for null. */
export function stamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface ConversationExportRow {
  id: string;
  status: string;
  channel: string | null;
  assigned_agent_id: string | null;
  unread_count: number | null;
  created_at: string;
  last_message_at: string | null;
  closed_at: string | null;
  last_message_text: string | null;
  contact: ContactRef | ContactRef[];
}

export function conversationCells(
  row: ConversationExportRow,
  agentName: (id: string | null) => string,
  phone: PhoneFormat = plainPhone,
): CsvValue[] {
  const contact = one(row.contact);
  return [
    row.id,
    contact?.name ?? '',
    phone(contact?.phone),
    row.channel ?? 'whatsapp',
    row.status,
    agentName(row.assigned_agent_id),
    row.unread_count ?? 0,
    stamp(row.created_at),
    stamp(row.last_message_at),
    stamp(row.closed_at),
    row.last_message_text ?? '',
  ];
}

export interface MessageExportRow {
  created_at: string;
  conversation_id: string;
  sender_type: string;
  sender_id: string | null;
  content_type: string;
  content_text: string | null;
  media_url: string | null;
  status: string;
  ai_generated: boolean | null;
  conversation: { contact: ContactRef | ContactRef[] } | { contact: ContactRef | ContactRef[] }[] | null;
}

export function messageCells(
  row: MessageExportRow,
  senderLabel: (row: MessageExportRow) => string,
  phone: PhoneFormat = plainPhone,
): CsvValue[] {
  const contact = one(one(row.conversation)?.contact);
  return [
    stamp(row.created_at),
    row.conversation_id,
    contact?.name ?? '',
    phone(contact?.phone),
    senderLabel(row),
    row.content_type,
    row.content_text ?? row.media_url ?? '',
    row.status,
  ];
}

export interface RecipientExportRow {
  status: string;
  created_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  replied_at: string | null;
  error_message: string | null;
  broadcast: { name: string; template_name: string } | { name: string; template_name: string }[] | null;
  contact: ContactRef | ContactRef[];
}

export function recipientCells(row: RecipientExportRow, phone: PhoneFormat = plainPhone): CsvValue[] {
  const broadcast = one(row.broadcast);
  const contact = one(row.contact);
  return [
    broadcast?.name ?? '',
    broadcast?.template_name ?? '',
    contact?.name ?? '',
    phone(contact?.phone),
    row.status,
    stamp(row.sent_at),
    stamp(row.delivered_at),
    stamp(row.read_at),
    stamp(row.replied_at),
    row.error_message ?? '',
  ];
}
