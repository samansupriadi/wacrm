// ============================================================
// Comment events from the Meta webhook (pure parser).
//
// Facebook Page, field `feed`:
//   { object: 'page', entry: [{ id: <page id>, changes: [{ field: 'feed',
//     value: { item: 'comment', verb: 'add'|'edited'|'remove'|'hide'|'unhide',
//              comment_id, post_id, parent_id, message,
//              from: { id, name }, created_time: <unix> } }] }] }
//   Top-level comments have parent_id === post_id.
//
// Instagram, field `comments`:
//   { object: 'instagram', entry: [{ id: <ig user id>, time, changes: [{
//     field: 'comments', value: { id, text, parent_id?,
//       from: { id, username }, media: { id, media_product_type } } }] }] }
// ============================================================

export type CommentEventKind = 'upsert' | 'remove' | 'hide' | 'unhide';

export interface CommentEvent {
  platform: 'facebook' | 'instagram';
  /** Page id or IG user id the webhook entry is for. */
  accountExternalId: string;
  kind: CommentEventKind;
  commentId: string;
  objectId: string | null;
  parentId: string | null;
  authorId: string | null;
  authorName: string;
  text: string;
  commentedAt: string;
}

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

function unixToIso(v: unknown, fallbackMs: number): string {
  const n = typeof v === 'number' ? v : Number(v);
  // Meta sends seconds; be lenient with milliseconds.
  const ms =
    Number.isFinite(n) && n > 0 ? (n < 1e12 ? n * 1000 : n) : fallbackMs;
  return new Date(ms).toISOString();
}

const FB_VERBS: Record<string, CommentEventKind> = {
  add: 'upsert',
  edited: 'upsert',
  edit: 'upsert',
  remove: 'remove',
  hide: 'hide',
  unhide: 'unhide',
};

export function parseCommentEvents(
  body: unknown,
  now = Date.now()
): CommentEvent[] {
  if (!body || typeof body !== 'object') return [];
  const { object, entry } = body as Obj;
  if ((object !== 'page' && object !== 'instagram') || !Array.isArray(entry))
    return [];

  const out: CommentEvent[] = [];
  for (const e of entry as Obj[]) {
    const accountExternalId = str(e?.id);
    if (!accountExternalId || !Array.isArray(e.changes)) continue;
    const entryTime = typeof e.time === 'number' ? e.time : null;

    for (const ch of e.changes as Obj[]) {
      const v = (ch?.value ?? {}) as Obj;

      if (object === 'page' && ch.field === 'feed' && v.item === 'comment') {
        const kind = FB_VERBS[String(v.verb)];
        const commentId = str(v.comment_id);
        if (!kind || !commentId) continue;
        const postId = str(v.post_id);
        const parent = str(v.parent_id);
        const from = (v.from ?? {}) as Obj;
        out.push({
          platform: 'facebook',
          accountExternalId,
          kind,
          commentId,
          objectId: postId,
          parentId: parent && parent !== postId ? parent : null,
          authorId: str(from.id),
          authorName: str(from.name) ?? '',
          text: typeof v.message === 'string' ? v.message : '',
          commentedAt: unixToIso(v.created_time, entryTime ?? now),
        });
      }

      if (object === 'instagram' && ch.field === 'comments') {
        const commentId = str(v.id);
        if (!commentId) continue;
        const from = (v.from ?? {}) as Obj;
        const media = (v.media ?? {}) as Obj;
        out.push({
          platform: 'instagram',
          accountExternalId,
          kind: 'upsert',
          commentId,
          objectId: str(media.id),
          parentId: str(v.parent_id),
          authorId: str(from.id),
          authorName: str(from.username) ?? '',
          text: typeof v.text === 'string' ? v.text : '',
          commentedAt: unixToIso(entryTime, now),
        });
      }
    }
  }
  return out;
}
