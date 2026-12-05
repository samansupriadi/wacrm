// Server helpers for comment rules (DB access).

import type { SupabaseClient } from '@supabase/supabase-js';

import type { RuleInput } from './rules';

export const RULE_COLUMNS =
  'id, name, social_account_ids, object_id, keywords, reply_text, dm_text, active, fired_count, last_fired_at, created_at';

/** Every chosen account must be one of this workspace's FB/IG accounts. */
export async function validateRuleTargets(
  db: SupabaseClient,
  accountId: string,
  input: RuleInput
): Promise<boolean> {
  if (input.social_account_ids.length === 0) return true;
  const { data } = await db
    .from('social_accounts')
    .select('id')
    .eq('account_id', accountId)
    .in('platform', ['facebook', 'instagram'])
    .in('id', input.social_account_ids);
  return (data ?? []).length === input.social_account_ids.length;
}
