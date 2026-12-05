import { describe, expect, it } from 'vitest';

import {
  isTelegramBotToken,
  normalizeTelegramChat,
  parseMedia,
  rollUpStatus,
  validatePost,
  type PostMedia,
} from './types';

const jpg: PostMedia = {
  url: 'https://x.test/a.jpg',
  kind: 'image',
  mime: 'image/jpeg',
};
const png: PostMedia = {
  url: 'https://x.test/a.png',
  kind: 'image',
  mime: 'image/png',
};
const mp4: PostMedia = {
  url: 'https://x.test/a.mp4',
  kind: 'video',
  mime: 'video/mp4',
};
const codes = (i: { issue: string }[]) => i.map((x) => x.issue);

describe('parseMedia', () => {
  it('accepts http(s) image/video entries', () => {
    expect(
      parseMedia([{ url: 'https://a.test/x.jpg', kind: 'image' }])
    ).toEqual([
      { url: 'https://a.test/x.jpg', kind: 'image', mime: null, name: null },
    ]);
    expect(parseMedia(undefined)).toEqual([]);
  });
  it('rejects other schemes and kinds', () => {
    expect(
      parseMedia([{ url: 'javascript:alert(1)', kind: 'image' }])
    ).toBeNull();
    expect(
      parseMedia([{ url: 'https://a.test/x.pdf', kind: 'document' }])
    ).toBeNull();
    expect(parseMedia('nope')).toBeNull();
  });
});

describe('validatePost', () => {
  it('requires content and, unless draft, a target', () => {
    expect(
      codes(
        validatePost(
          { caption: ' ', media: [], platforms: [] },
          { requireTargets: true }
        )
      )
    ).toEqual(['empty', 'noTargets']);
    expect(
      validatePost(
        { caption: 'hi', media: [], platforms: [] },
        { requireTargets: false }
      )
    ).toEqual([]);
  });
  it('enforces Instagram rules', () => {
    const ig = (media: PostMedia[], caption = 'x') =>
      codes(
        validatePost(
          { caption, media, platforms: ['instagram'] },
          { requireTargets: true }
        )
      );
    expect(ig([])).toContain('instagramNeedsMedia');
    expect(ig([png])).toContain('instagramJpegOnly');
    expect(ig([jpg, mp4])).toContain('instagramOneVideo');
    expect(ig([jpg], 'a'.repeat(2201))).toContain('instagramCaptionTooLong');
    expect(ig([jpg, jpg])).toEqual([]);
    expect(ig([mp4])).toEqual([]);
  });
  it('detects JPEG by extension when mime is unknown', () => {
    const m = { url: 'https://x.test/photo.JPG?v=1', kind: 'image' as const };
    expect(
      validatePost(
        { caption: '', media: [m], platforms: ['instagram'] },
        { requireTargets: true }
      )
    ).toEqual([]);
  });
  it('enforces Facebook and Telegram rules', () => {
    expect(
      codes(
        validatePost(
          { caption: 'x', media: [mp4, jpg], platforms: ['facebook'] },
          { requireTargets: true }
        )
      )
    ).toEqual(['facebookOneVideo']);
    expect(
      codes(
        validatePost(
          { caption: 'a'.repeat(4097), media: [], platforms: ['telegram'] },
          { requireTargets: true }
        )
      )
    ).toEqual(['telegramTextTooLong']);
    expect(
      validatePost(
        {
          caption: 'a'.repeat(4097),
          media: [png],
          platforms: ['telegram', 'facebook'],
        },
        { requireTargets: true }
      )
    ).toEqual([]);
  });
});

describe('rollUpStatus', () => {
  it('rolls per-target results into a post status', () => {
    expect(
      rollUpStatus([{ status: 'published' }, { status: 'published' }], 2)
    ).toBe('published');
    expect(
      rollUpStatus([{ status: 'published' }, { status: 'failed' }], 2)
    ).toBe('partial');
    expect(rollUpStatus([{ status: 'failed' }], 1)).toBe('failed');
    expect(
      rollUpStatus([{ status: 'processing' }, { status: 'published' }], 2)
    ).toBe('publishing');
    expect(rollUpStatus([{ status: 'published' }], 2)).toBe('publishing');
  });
});

describe('telegram inputs', () => {
  it('validates bot tokens', () => {
    expect(
      isTelegramBotToken('123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw')
    ).toBe(true);
    expect(isTelegramBotToken('nope')).toBe(false);
  });
  it('normalizes chat references', () => {
    expect(normalizeTelegramChat('tokomaju')).toBe('@tokomaju');
    expect(normalizeTelegramChat('https://t.me/tokomaju')).toBe('@tokomaju');
    expect(normalizeTelegramChat('-1001234567890')).toBe('-1001234567890');
    expect(normalizeTelegramChat('bad chat!')).toBeNull();
  });
});
