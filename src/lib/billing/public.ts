// Public pricing data for the landing + /pricing pages (anon-readable
// tables: `plans`, `billing_settings`). Never throws: a misconfigured
// database renders the page without prices instead of a 500.

import { createClient } from '@/lib/supabase/server';
import { PLAN_COLUMNS, type Plan } from './plans';

export interface PublicPricing {
  plans: Plan[];
  trialDays: number;
  trialPlanId: string;
}

export async function getPublicPricing(): Promise<PublicPricing> {
  try {
    const db = await createClient();
    const [plansRes, cfgRes] = await Promise.all([
      db
        .from('plans')
        .select(PLAN_COLUMNS)
        .eq('is_public', true)
        .order('sort_order', { ascending: true }),
      db
        .from('billing_settings')
        .select('trial_plan_id, trial_days')
        .maybeSingle(),
    ]);
    return {
      plans: (plansRes.data ?? []) as Plan[],
      trialDays: cfgRes.data?.trial_days ?? 0,
      trialPlanId: cfgRes.data?.trial_plan_id ?? '',
    };
  } catch (err) {
    console.error('[getPublicPricing] failed:', err);
    return { plans: [], trialDays: 0, trialPlanId: '' };
  }
}
