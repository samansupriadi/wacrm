// ============================================================
// Comment auto-reply rules — pure matching and validation.
// ============================================================

export interface CommentRule {
  id: string;
  name: string;
  social_account_ids: string[];
  object_id: string | null;
  keywords: string[];
  reply_text: string;
  dm_text: string;
  active: boolean;
  created_at: string;
}

export interface RuleComment {
  social_account_id: string;
  object_id: string | null;
  text: string;
  author_name: string;
  commented_at: string;
  parent_external_id: string | null;
}

/** Meta only allows a private reply within 7 days of the comment. */
export const RULE_MAX_AGE_MS = 7 * 864e5;

/** Lowercase, collapse whitespace, strip accents. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function ruleMatches(
  rule: CommentRule,
  c: RuleComment,
  now = Date.now()
): boolean {
  if (!rule.active) return false;
  // Only top-level comments: replies in a thread are conversations.
  if (c.parent_external_id) return false;
  const at = Date.parse(c.commented_at);
  // Never fire on comments written before the rule existed, or too old.
  if (!Number.isFinite(at) || at < Date.parse(rule.created_at) - 60_000)
    return false;
  if (now - at > RULE_MAX_AGE_MS) return false;
  if (
    rule.social_account_ids.length > 0 &&
    !rule.social_account_ids.includes(c.social_account_id)
  )
    return false;
  if (rule.object_id && rule.object_id !== c.object_id) return false;
  if (rule.keywords.length === 0) return true;
  const text = normalizeText(c.text);
  return rule.keywords.some((k) => {
    const kw = normalizeText(k);
    return kw.length > 0 && text.includes(kw);
  });
}

/** First matching rule, oldest first (stable, predictable). */
export function pickRule(
  rules: CommentRule[],
  c: RuleComment,
  now = Date.now()
): CommentRule | null {
  return (
    [...rules]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .find((r) => ruleMatches(r, c, now)) ?? null
  );
}

/** `{name}` → the commenter's first name (or nothing). */
export function renderTemplate(template: string, authorName: string): string {
  const first = authorName.trim().split(/\s+/)[0] ?? '';
  return template
    .replace(/\{name\}/g, first)
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim();
}

export type RuleIssue =
  | 'nameRequired'
  | 'actionRequired'
  | 'tooManyKeywords'
  | 'textTooLong'
  | 'badRequest';

export interface RuleInput {
  name: string;
  social_account_ids: string[];
  object_id: string | null;
  keywords: string[];
  reply_text: string;
  dm_text: string;
  active: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRuleInput(
  raw: unknown
): { ok: true; value: RuleInput } | { ok: false; error: RuleIssue } {
  if (!raw || typeof raw !== 'object')
    return { ok: false, error: 'badRequest' };
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '';
  if (!name) return { ok: false, error: 'nameRequired' };

  const ids = Array.isArray(r.social_account_ids) ? r.social_account_ids : [];
  if (!ids.every((x) => typeof x === 'string' && UUID.test(x)))
    return { ok: false, error: 'badRequest' };

  const kwRaw = Array.isArray(r.keywords) ? r.keywords : [];
  const keywords = [
    ...new Set(
      kwRaw
        .filter((k): k is string => typeof k === 'string')
        .map((k) => normalizeText(k).slice(0, 60))
        .filter(Boolean)
    ),
  ];
  if (keywords.length > 20) return { ok: false, error: 'tooManyKeywords' };

  const reply_text =
    typeof r.reply_text === 'string' ? r.reply_text.trim() : '';
  const dm_text = typeof r.dm_text === 'string' ? r.dm_text.trim() : '';
  if (reply_text.length > 1000 || dm_text.length > 1000)
    return { ok: false, error: 'textTooLong' };
  if (!reply_text && !dm_text) return { ok: false, error: 'actionRequired' };

  const object_id =
    typeof r.object_id === 'string' &&
    /^[0-9_]{1,100}$/.test(r.object_id.trim())
      ? r.object_id.trim()
      : null;

  return {
    ok: true,
    value: {
      name,
      social_account_ids: [...new Set(ids as string[])],
      object_id,
      keywords,
      reply_text,
      dm_text,
      active: r.active !== false,
    },
  };
}
