import { describe, expect, it, vi } from 'vitest';

import {
  facebookComments,
  facebookMetrics,
  instagramComments,
  instagramMetrics,
  readInsights,
  replyToComment,
  setCommentHidden,
} from './engage';

type Call = {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
};

/** Routes by URL substring so parallel calls get the right answer. */
function routedFetch(routes: [RegExp, unknown][]) {
  const calls: Call[] = [];
  const f = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({
      url: u,
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    const hit = routes.find(([re]) => re.test(u));
    const r = hit ? hit[1] : { error: { message: 'no route' } };
    return new Response(JSON.stringify(r), {
      status: (r as { error?: unknown })?.error ? 400 : 200,
    });
  });
  return { f: f as unknown as typeof fetch, calls };
}

describe('readInsights', () => {
  it('reads both values[] and total_value shapes', () => {
    expect(
      readInsights([
        { name: 'reach', values: [{ value: 12 }] },
        { name: 'saved', total_value: { value: 3 } },
        { name: 'shares', values: [{ value: 'x' }] },
      ])
    ).toEqual({ reach: 12, saved: 3, shares: null });
  });
});

describe('facebookMetrics', () => {
  it('sums reactions, comments, shares and reach', async () => {
    const { f } = routedFetch([
      [
        /insights/,
        {
          data: [{ name: 'post_impressions_unique', values: [{ value: 90 }] }],
        },
      ],
      [
        /fields=.*shares/,
        {
          reactions: { summary: { total_count: 5 } },
          comments: { summary: { total_count: 2 } },
        },
      ],
    ]);
    expect(await facebookMetrics('1_2', 'tok', f)).toEqual({
      likes: 5,
      comments: 2,
      shares: 0,
      reach: 90,
      saves: null,
    });
  });

  it('falls back without shares for videos and tolerates missing insights', async () => {
    const { f } = routedFetch([
      [/fields=.*shares/, { error: { message: 'no shares on video' } }],
      [
        /fields=reactions/,
        {
          reactions: { summary: { total_count: 7 } },
          comments: { summary: { total_count: 1 } },
        },
      ],
    ]);
    const m = await facebookMetrics('999', 'tok', f);
    expect(m).toMatchObject({
      likes: 7,
      comments: 1,
      shares: null,
      reach: null,
    });
  });
});

describe('instagramMetrics', () => {
  it('reads counts and insights', async () => {
    const { f } = routedFetch([
      [
        /insights/,
        {
          data: [
            { name: 'reach', values: [{ value: 40 }] },
            { name: 'saved', values: [{ value: 4 }] },
            { name: 'shares', values: [{ value: 1 }] },
          ],
        },
      ],
      [/fields=like_count/, { like_count: 10, comments_count: 3 }],
    ]);
    expect(await instagramMetrics('m1', 'tok', f)).toEqual({
      likes: 10,
      comments: 3,
      shares: 1,
      reach: 40,
      saves: 4,
    });
  });
});

describe('comments', () => {
  it('maps Facebook comments and flags the Page’s own', async () => {
    const { f } = routedFetch([
      [
        /comments/,
        {
          data: [
            {
              id: 'c1',
              message: 'Ready stock?',
              created_time: '2026-12-01T10:00:00+0000',
              from: { id: '55', name: 'Ani' },
            },
            {
              id: 'c2',
              message: 'Ready kak',
              from: { id: 'PAGE', name: 'Toko' },
              parent: { id: 'c1' },
              is_hidden: false,
            },
          ],
        },
      ],
    ]);
    const out = await facebookComments('1_2', 'PAGE', 'tok', f);
    expect(out[0]).toMatchObject({
      externalId: 'c1',
      authorName: 'Ani',
      isOwn: false,
      parentExternalId: null,
    });
    expect(out[1]).toMatchObject({ isOwn: true, parentExternalId: 'c1' });
  });

  it('flattens Instagram replies and matches own username', async () => {
    const { f } = routedFetch([
      [
        /comments/,
        {
          data: [
            {
              id: 'i1',
              text: 'Harga?',
              username: 'budi',
              timestamp: '2026-12-01T10:00:00+0000',
              replies: {
                data: [{ id: 'i2', text: 'DM ya', username: 'TokoMaju' }],
              },
            },
          ],
        },
      ],
    ]);
    const out = await instagramComments('m1', '178', 'tokomaju', 'tok', f);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ authorName: 'budi', isOwn: false });
    expect(out[1]).toMatchObject({ parentExternalId: 'i1', isOwn: true });
  });

  it('replies on the right edge per platform', async () => {
    const { f, calls } = routedFetch([[/./, { id: 'new' }]]);
    expect(await replyToComment('instagram', 'i1', 'tok', 'hi', f)).toBe('new');
    await replyToComment('facebook', 'c1', 'tok', 'hi', f);
    expect(calls[0].url).toMatch(/\/i1\/replies$/);
    expect(calls[1].url).toMatch(/\/c1\/comments$/);
  });

  it('hides with the platform-specific field', async () => {
    const { f, calls } = routedFetch([[/./, { success: true }]]);
    await setCommentHidden('instagram', 'i1', 'tok', true, f);
    await setCommentHidden('facebook', 'c1', 'tok', false, f);
    expect(calls[0].body).toEqual({ hide: true });
    expect(calls[1].body).toEqual({ is_hidden: false });
  });
});
