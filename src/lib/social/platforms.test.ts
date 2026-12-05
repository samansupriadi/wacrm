import { describe, expect, it, vi } from 'vitest';

import {
  inspectTelegramChat,
  publishFacebook,
  publishInstagram,
  publishTelegram,
  PublishError,
} from './platforms';

type Call = { url: string; body: Record<string, unknown> | null };

function fakeFetch(responses: unknown[]) {
  const calls: Call[] = [];
  const f = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({
      url: String(url),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    const r = responses.shift();
    return new Response(JSON.stringify(r), {
      status: (r as { error?: unknown })?.error ? 400 : 200,
    });
  });
  return { f: f as unknown as typeof fetch, calls };
}

const img = (n: number) => ({
  url: `https://cdn.test/${n}.jpg`,
  kind: 'image' as const,
});

describe('publishFacebook', () => {
  it('posts text to the feed', async () => {
    const { f, calls } = fakeFetch([{ id: '1_2' }]);
    const out = await publishFacebook('1', 'tok', 'hi', [], f);
    expect(calls[0].url).toMatch(/\/1\/feed$/);
    expect(out).toEqual({
      status: 'published',
      externalId: '1_2',
      permalink: 'https://www.facebook.com/1_2',
    });
  });
  it('uploads several photos unpublished, then one feed post', async () => {
    const { f, calls } = fakeFetch([{ id: 'p1' }, { id: 'p2' }, { id: '1_9' }]);
    await publishFacebook('1', 'tok', 'cap', [img(1), img(2)], f);
    expect(calls[0].body).toEqual({ url: img(1).url, published: false });
    expect(calls[2].body).toEqual({
      message: 'cap',
      attached_media: [{ media_fbid: 'p1' }, { media_fbid: 'p2' }],
    });
  });
  it('surfaces Graph errors', async () => {
    const { f } = fakeFetch([{ error: { message: 'bad token' } }]);
    await expect(publishFacebook('1', 't', 'x', [], f)).rejects.toThrow(
      PublishError
    );
  });
});

describe('publishInstagram', () => {
  it('creates a carousel and publishes it', async () => {
    const { f, calls } = fakeFetch([
      { id: 'c1' },
      { id: 'c2' },
      { id: 'parent' },
      { id: 'm1' },
      { permalink: 'https://instagram.com/p/x' },
    ]);
    const out = await publishInstagram('ig', 'tok', 'cap', [img(1), img(2)], f);
    expect(calls[2].body).toEqual({
      media_type: 'CAROUSEL',
      children: 'c1,c2',
      caption: 'cap',
    });
    expect(calls[3].body).toEqual({ creation_id: 'parent' });
    expect(out).toEqual({
      status: 'published',
      externalId: 'm1',
      permalink: 'https://instagram.com/p/x',
    });
  });
  it('leaves reels processing for the scheduler', async () => {
    const { f } = fakeFetch([{ id: 'reel' }]);
    const out = await publishInstagram(
      'ig',
      'tok',
      'c',
      [{ url: 'https://cdn.test/v.mp4', kind: 'video' }],
      f
    );
    expect(out).toEqual({ status: 'processing', containerId: 'reel' });
  });
  it('retries later when Meta says the media is not ready', async () => {
    const { f } = fakeFetch([
      { id: 'c' },
      { error: { message: 'Media ID is not ready', code: 9007 } },
    ]);
    expect(await publishInstagram('ig', 'tok', 'c', [img(1)], f)).toEqual({
      status: 'processing',
      containerId: 'c',
    });
  });
});

describe('publishTelegram', () => {
  const msg = { message_id: 5, chat: { id: -100, username: 'toko' } };
  it('sends a photo with caption and links the message', async () => {
    const { f, calls } = fakeFetch([{ ok: true, result: msg }]);
    const out = await publishTelegram('T', '@toko', 'cap', [img(1)], f);
    expect(calls[0].url).toBe('https://api.telegram.org/botT/sendPhoto');
    expect(calls[0].body).toEqual({
      chat_id: '@toko',
      photo: img(1).url,
      caption: 'cap',
    });
    expect(out).toEqual({
      status: 'published',
      externalId: '5',
      permalink: 'https://t.me/toko/5',
    });
  });
  it('sends a long caption as a separate message after an album', async () => {
    const { f, calls } = fakeFetch([
      { ok: true, result: [msg, msg] },
      { ok: true, result: msg },
    ]);
    await publishTelegram('T', '@toko', 'a'.repeat(1500), [img(1), img(2)], f);
    expect(calls[0].url).toMatch(/sendMediaGroup$/);
    expect((calls[0].body!.media as object[])[0]).not.toHaveProperty('caption');
    expect(calls[1].url).toMatch(/sendMessage$/);
  });
  it('rejects a bot that cannot post in a channel', async () => {
    const { f } = fakeFetch([
      { ok: true, result: { id: 1 } },
      { ok: true, result: { id: -100, title: 'Toko', type: 'channel' } },
      { ok: true, result: { status: 'member' } },
    ]);
    await expect(inspectTelegramChat('T', '@toko', f)).rejects.toThrow(
      'BOT_NOT_ADMIN'
    );
  });
});
