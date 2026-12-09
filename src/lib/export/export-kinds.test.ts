import { describe, expect, it } from 'vitest';
import {
  conversationCells,
  isExportKind,
  messageCells,
  one,
  recipientCells,
  stamp,
} from './export-kinds';

const local = (y: number, m: number, d: number, h: number, min: number) =>
  new Date(y, m - 1, d, h, min).toISOString();

describe('helpers', () => {
  it('validates kinds', () => {
    expect(isExportKind('messages')).toBe(true);
    expect(isExportKind('payments')).toBe(false);
  });

  it('unwraps embeds and formats local timestamps', () => {
    expect(one([{ a: 1 }])).toEqual({ a: 1 });
    expect(one(null)).toBeNull();
    expect(stamp(local(2026, 12, 9, 7, 5))).toBe('2026-12-09 07:05');
    expect(stamp(null)).toBe('');
    expect(stamp('garbage')).toBe('');
  });
});

describe('row mappers', () => {
  it('maps a conversation with an array-typed contact embed', () => {
    const cells = conversationCells(
      {
        id: 'c1',
        status: 'open',
        channel: null,
        assigned_agent_id: 'u1',
        unread_count: 2,
        created_at: local(2026, 12, 1, 9, 0),
        last_message_at: null,
        closed_at: null,
        last_message_text: 'hi',
        contact: [{ name: 'Budi', phone: '62811' }],
      },
      (id) => (id === 'u1' ? 'Sari' : '-'),
    );
    expect(cells).toEqual(['c1', 'Budi', '62811', 'whatsapp', 'open', 'Sari', 2, '2026-12-01 09:00', '', '', 'hi']);
  });

  it('falls back to the media url for non-text messages', () => {
    const cells = messageCells(
      {
        created_at: local(2026, 12, 2, 10, 30),
        conversation_id: 'c1',
        sender_type: 'customer',
        sender_id: null,
        content_type: 'image',
        content_text: null,
        media_url: 'https://x/y.jpg',
        status: 'delivered',
        ai_generated: false,
        conversation: { contact: { name: null, phone: '62811' } },
      },
      () => 'Pelanggan',
    );
    expect(cells).toEqual(['2026-12-02 10:30', 'c1', '', '62811', 'Pelanggan', 'image', 'https://x/y.jpg', 'delivered']);
  });

  it('maps a broadcast recipient', () => {
    expect(
      recipientCells({
        status: 'failed',
        created_at: local(2026, 12, 3, 8, 0),
        sent_at: null,
        delivered_at: null,
        read_at: null,
        replied_at: null,
        error_message: '131026',
        broadcast: { name: 'Promo', template_name: 'promo_des' },
        contact: { name: 'Ani', phone: '62822' },
      }),
    ).toEqual(['Promo', 'promo_des', 'Ani', '62822', 'failed', '', '', '', '', '131026']);
  });
});
