import { describe, expect, it } from 'vitest';

import { parseCommentEvents } from './webhook';

describe('parseCommentEvents', () => {
  it('parses a Facebook feed comment and its verbs', () => {
    const body = {
      object: 'page',
      entry: [
        {
          id: 'PAGE',
          time: 1764900000,
          changes: [
            {
              field: 'feed',
              value: {
                item: 'comment',
                verb: 'add',
                comment_id: 'P_1_C1',
                post_id: 'PAGE_1',
                parent_id: 'PAGE_1',
                message: 'Harga?',
                from: { id: '55', name: 'Ani' },
                created_time: 1764900000,
              },
            },
            {
              field: 'feed',
              value: {
                item: 'comment',
                verb: 'add',
                comment_id: 'P_1_C2',
                post_id: 'PAGE_1',
                parent_id: 'P_1_C1',
                message: 'reply',
              },
            },
            {
              field: 'feed',
              value: { item: 'comment', verb: 'hide', comment_id: 'X' },
            },
            { field: 'feed', value: { item: 'reaction', verb: 'add' } },
            {
              field: 'feed',
              value: { item: 'comment', verb: 'weird', comment_id: 'Y' },
            },
          ],
        },
      ],
    };
    const out = parseCommentEvents(body);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({
      platform: 'facebook',
      accountExternalId: 'PAGE',
      kind: 'upsert',
      objectId: 'PAGE_1',
      parentId: null,
      authorName: 'Ani',
      commentedAt: new Date(1764900000 * 1000).toISOString(),
    });
    expect(out[1].parentId).toBe('P_1_C1');
    expect(out[2].kind).toBe('hide');
  });

  it('parses Instagram comments', () => {
    const out = parseCommentEvents({
      object: 'instagram',
      entry: [
        {
          id: 'IG',
          time: 1764900000,
          changes: [
            {
              field: 'comments',
              value: {
                id: 'c9',
                text: 'info dong',
                from: { id: '77', username: 'budi' },
                media: { id: 'm1', media_product_type: 'FEED' },
              },
            },
            { field: 'mentions', value: { id: 'z' } },
          ],
        },
      ],
    });
    expect(out).toEqual([
      expect.objectContaining({
        platform: 'instagram',
        accountExternalId: 'IG',
        commentId: 'c9',
        objectId: 'm1',
        authorName: 'budi',
        text: 'info dong',
        parentId: null,
      }),
    ]);
  });

  it('ignores messaging payloads and junk', () => {
    expect(
      parseCommentEvents({
        object: 'page',
        entry: [{ id: 'P', messaging: [] }],
      })
    ).toEqual([]);
    expect(
      parseCommentEvents({ object: 'whatsapp_business_account', entry: [] })
    ).toEqual([]);
    expect(parseCommentEvents(null)).toEqual([]);
  });
});
