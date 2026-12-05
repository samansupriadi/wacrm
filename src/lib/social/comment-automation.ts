// ============================================================
// Real-time comments and auto-replies (service role).
//
//   ingestCommentEvents — store comment events from the Meta webhook
//     for every workspace that connected that Page / IG account, then
//     run the auto-reply rules on the new ones.
//   runCommentRules — check each unchecked comment once against the
//     workspace's active rules; reply publicly and/or send a private
//     reply (DM). Also run by the cron for comments found by the sync.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { isAccountSuspended } from '@/lib/billing/server';
import { decrypt } from '@/lib/whatsapp/encryption';

import { replyToComment, sendPrivateReply, type RemoteComment } from './engage';
import { storeComments } from './engage-service';
import type { Fetch } from './platforms';
import {
  pickRule,
  renderTemplate,
  RULE_MAX_AGE_MS,
  type CommentRule,
} from './rules';
import type { CommentEvent } from './webhook';

interface AccountRow {
  id: string;
  account_id: string;
  platform: 'facebook' | 'instagram';
  external_id: string;
  name: string;
  username: string | null;
  access_token: string;
}

const ACCOUNT_COLUMNS =
  'id, account_id, platform, external_id, name, username, access_token';

const errText = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).slice(0, 300);

function isOwnAuthor(acc: AccountRow, ev: CommentEvent): boolean {
  if (ev.authorId && ev.authorId === acc.external_id) return true;
  return (
    acc.platform === 'instagram' &&
    !!acc.username &&
    ev.authorName.toLowerCase() === acc.username.toLowerCase()
  );
}

export async function ingestCommentEvents(
  db: SupabaseClient,
  events: CommentEvent[],
  f: Fetch = fetch
): Promise<{
  stored: number;
  rules: Awaited<ReturnType<typeof runCommentRules>> | null;
}> {
  const fresh: string[] = [];
  let stored = 0;

  for (const ev of events) {
    const { data: accs } = await db
      .from('social_accounts')
      .select(ACCOUNT_COLUMNS)
      .eq('platform', ev.platform)
      .eq('external_id', ev.accountExternalId);
    for (const acc of (accs ?? []) as AccountRow[]) {
      if (ev.kind === 'remove') {
        await db
          .from('social_comments')
          .delete()
          .eq('social_account_id', acc.id)
          .eq('external_id', ev.commentId);
        continue;
      }
      if (ev.kind === 'hide' || ev.kind === 'unhide') {
        await db
          .from('social_comments')
          .update({ is_hidden: ev.kind === 'hide' })
          .eq('social_account_id', acc.id)
          .eq('external_id', ev.commentId);
        continue;
      }

      // Link to our own post when it was published from the app.
      let result: { id: string; post_id: string } | null = null;
      if (ev.objectId) {
        const { data } = await db
          .from('social_post_results')
          .select('id, post_id')
          .eq('social_account_id', acc.id)
          .eq('external_id', ev.objectId)
          .limit(1)
          .maybeSingle();
        result = (data as { id: string; post_id: string } | null) ?? null;
      }
      const comment: RemoteComment = {
        externalId: ev.commentId,
        parentExternalId: ev.parentId,
        authorName: ev.authorName,
        authorId: ev.authorId,
        text: ev.text,
        commentedAt: ev.commentedAt,
        isHidden: false,
        isOwn: isOwnAuthor(acc, ev),
      };
      const ids = await storeComments(
        db,
        {
          account_id: acc.account_id,
          social_account_id: acc.id,
          platform: acc.platform,
          result_id: result?.id ?? null,
          post_id: result?.post_id ?? null,
          object_id: ev.objectId ?? '',
          ...(ev.platform === 'facebook' && ev.objectId
            ? { object_permalink: `https://www.facebook.com/${ev.objectId}` }
            : {}),
        },
        [comment]
      );
      stored++;
      fresh.push(...ids);
    }
  }

  const rules = fresh.length
    ? await runCommentRules(db, { ids: fresh }, f)
    : null;
  return { stored, rules };
}

export async function runCommentRules(
  db: SupabaseClient,
  opts: { ids?: string[]; limit?: number } = {},
  f: Fetch = fetch
): Promise<{ checked: number; fired: number; failed: number }> {
  const since = new Date(Date.now() - RULE_MAX_AGE_MS).toISOString();

  if (!opts.ids) {
    // Too old for any rule: settle them so the scan stays small.
    await db
      .from('social_comments')
      .update({ rules_checked_at: new Date().toISOString() })
      .is('rules_checked_at', null)
      .lt('commented_at', since);
  }

  let q = db
    .from('social_comments')
    .select(
      'id, account_id, social_account_id, platform, external_id, parent_external_id, object_id, text, author_name, commented_at'
    )
    .is('rules_checked_at', null)
    .eq('is_own', false)
    .gte('commented_at', since)
    .order('commented_at')
    .limit(opts.limit ?? 50);
  if (opts.ids) q = q.in('id', opts.ids);
  const { data } = await q;
  const comments = (data ?? []) as {
    id: string;
    account_id: string;
    social_account_id: string;
    platform: 'facebook' | 'instagram';
    external_id: string;
    parent_external_id: string | null;
    object_id: string | null;
    text: string;
    author_name: string;
    commented_at: string;
  }[];
  if (comments.length === 0) return { checked: 0, fired: 0, failed: 0 };

  const accountIds = [...new Set(comments.map((c) => c.account_id))];
  const { data: ruleRows } = await db
    .from('social_comment_rules')
    .select(
      'id, account_id, name, social_account_ids, object_id, keywords, reply_text, dm_text, active, created_at'
    )
    .in('account_id', accountIds)
    .eq('active', true);
  const rulesByAccount = new Map<string, CommentRule[]>();
  for (const r of (ruleRows ?? []) as (CommentRule & {
    account_id: string;
  })[]) {
    rulesByAccount.set(r.account_id, [
      ...(rulesByAccount.get(r.account_id) ?? []),
      r,
    ]);
  }

  const suspended = new Map<string, boolean>();
  const accounts = new Map<string, AccountRow | null>();
  let checked = 0;
  let fired = 0;
  let failed = 0;

  for (const c of comments) {
    // Claim: each comment is evaluated exactly once.
    const { data: claimed } = await db
      .from('social_comments')
      .update({ rules_checked_at: new Date().toISOString() })
      .eq('id', c.id)
      .is('rules_checked_at', null)
      .select('id');
    if (!claimed?.length) continue;
    checked++;

    const rule = pickRule(rulesByAccount.get(c.account_id) ?? [], c);
    if (!rule) continue;

    if (!suspended.has(c.account_id))
      suspended.set(c.account_id, await isAccountSuspended(c.account_id));
    if (suspended.get(c.account_id)) continue;

    if (!accounts.has(c.social_account_id)) {
      const { data: acc } = await db
        .from('social_accounts')
        .select(ACCOUNT_COLUMNS)
        .eq('id', c.social_account_id)
        .maybeSingle();
      accounts.set(c.social_account_id, (acc as AccountRow | null) ?? null);
    }
    const acc = accounts.get(c.social_account_id);
    if (!acc) continue;

    const token = decrypt(acc.access_token);
    const errors: string[] = [];
    let replied = false;
    let dmSent = false;

    if (rule.reply_text) {
      const text = renderTemplate(rule.reply_text, c.author_name);
      try {
        const newId = await replyToComment(
          c.platform,
          c.external_id,
          token,
          text,
          f
        );
        replied = true;
        await db.from('social_comments').upsert(
          {
            account_id: c.account_id,
            social_account_id: c.social_account_id,
            platform: c.platform,
            object_id: c.object_id,
            external_id: newId.slice(0, 100),
            parent_external_id: c.external_id,
            author_name:
              acc.platform === 'instagram' && acc.username
                ? acc.username
                : acc.name,
            text,
            commented_at: new Date().toISOString(),
            is_own: true,
            status: 'done',
            rules_checked_at: new Date().toISOString(),
            rule_id: rule.id,
          },
          { onConflict: 'social_account_id,external_id' }
        );
      } catch (err) {
        errors.push(`reply: ${errText(err)}`);
      }
    }
    if (rule.dm_text) {
      try {
        await sendPrivateReply(
          c.external_id,
          token,
          renderTemplate(rule.dm_text, c.author_name),
          f
        );
        dmSent = true;
      } catch (err) {
        errors.push(`dm: ${errText(err)}`);
      }
    }

    const ok = replied || dmSent;
    await db
      .from('social_comments')
      .update({
        rule_id: rule.id,
        auto_replied_at: ok ? new Date().toISOString() : null,
        auto_error: errors.length ? errors.join(' · ').slice(0, 500) : null,
        ...(replied
          ? { status: 'done', replied_at: new Date().toISOString() }
          : {}),
      })
      .eq('id', c.id);
    if (ok) {
      fired++;
      await db.rpc('social_rule_fired', { p_rule: rule.id });
    }
    if (errors.length) failed++;
  }
  return { checked, fired, failed };
}
