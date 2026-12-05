import { describe, expect, it } from 'vitest';

import { parseMetaWebhook } from './parse';
import { buildSendBody } from './graph';
import { toOutgoing } from './send';

describe('parseMetaWebhook', () => {
  it('parses Messenger text and skips echoes, reads and own messages', () => {
    const events = parseMetaWebhook({
      object: 'page',
      entry: [
        {
          id: '1001',
          messaging: [
            {
              sender: { id: '5551' },
              recipient: { id: '1001' },
              timestamp: 1700000000000,
              message: { mid: 'm1', text: 'Halo' },
            },
            {
              sender: { id: '1001' },
              recipient: { id: '5551' },
              message: { mid: 'm2', text: 'echo', is_echo: true },
            },
            {
              sender: { id: '5551' },
              recipient: { id: '1001' },
              read: { watermark: 1 },
            },
          ],
        },
      ],
    });
    expect(events).toEqual([
      {
        channel: 'messenger',
        channelAccountId: '1001',
        senderId: '5551',
        mid: 'm1',
        timestamp: 1700000000000,
        contentType: 'text',
        text: 'Halo',
        mediaUrl: null,
      },
    ]);
  });

  it('parses Instagram attachments, one event each, text on the first', () => {
    const events = parseMetaWebhook({
      object: 'instagram',
      entry: [
        {
          id: '1784',
          messaging: [
            {
              sender: { id: 'ig9' },
              recipient: { id: '1784' },
              timestamp: 1,
              message: {
                mid: 'mm',
                text: 'lihat ini',
                attachments: [
                  { type: 'image', payload: { url: 'https://cdn/x.jpg' } },
                  { type: 'file', payload: { url: 'https://cdn/y.pdf' } },
                  { type: 'story_mention', payload: { url: 'https://cdn/s' } },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(
      events.map((e) => [e.channel, e.mid, e.contentType, e.text, e.mediaUrl])
    ).toEqual([
      ['instagram', 'mm', 'image', 'lihat ini', 'https://cdn/x.jpg'],
      ['instagram', 'mm#1', 'document', null, 'https://cdn/y.pdf'],
      ['instagram', 'mm#2', 'text', '[story_mention] https://cdn/s', null],
    ]);
  });

  it('turns postbacks into text and ignores unknown objects / junk', () => {
    expect(
      parseMetaWebhook({
        object: 'page',
        entry: [
          {
            id: '1',
            messaging: [
              {
                sender: { id: '2' },
                postback: { mid: 'p1', title: 'Lihat harga', payload: 'PRICE' },
              },
            ],
          },
        ],
      }).map((e) => e.text)
    ).toEqual(['Lihat harga']);
    expect(
      parseMetaWebhook({ object: 'whatsapp_business_account', entry: [] })
    ).toEqual([]);
    expect(parseMetaWebhook(null)).toEqual([]);
    expect(parseMetaWebhook({ object: 'page', entry: [{ id: 5 }] })).toEqual(
      []
    );
  });
});

describe('outbound', () => {
  it('maps message types and refuses WhatsApp-only kinds', () => {
    expect(toOutgoing({ messageType: 'text', contentText: ' hai ' })).toEqual({
      kind: 'text',
      text: 'hai',
    });
    expect(
      toOutgoing({ messageType: 'document', mediaUrl: 'https://x/a.pdf' })
    ).toEqual({ kind: 'file', url: 'https://x/a.pdf' });
    expect(() => toOutgoing({ messageType: 'template' })).toThrow(
      /only available on WhatsApp/
    );
    expect(() =>
      toOutgoing({ messageType: 'text', contentText: '  ' })
    ).toThrow();
    expect(() => toOutgoing({ messageType: 'image' })).toThrow(/media_url/);
  });

  it('builds Send API bodies', () => {
    expect(buildSendBody('r1', { kind: 'text', text: 'hi' })).toEqual({
      recipient: { id: 'r1' },
      messaging_type: 'RESPONSE',
      message: { text: 'hi' },
    });
    expect(
      buildSendBody('r1', { kind: 'image', url: 'https://x/a.png' })
    ).toEqual({
      recipient: { id: 'r1' },
      messaging_type: 'RESPONSE',
      message: {
        attachment: {
          type: 'image',
          payload: { url: 'https://x/a.png', is_reusable: false },
        },
      },
    });
  });
});
