// Public pricing data for the landing + /pricing pages (anon-readable
// tables: `plans`, `billing_settings`). Never throws: a misconfigured
// database renders the page without prices instead of a 500.

import { createClient } from '@supabase/supabase-js';
import { PLAN_COLUMNS, type Plan } from './plans';

export interface PublicPricing {
  plans: Plan[];
  trialDays: number;
  trialPlanId: string;
}

export async function getPublicPricing(): Promise<PublicPricing> {
  try {
    // Cookie-less anon client: the data is public (RLS allows anon
    // SELECT) and reading cookies here would make Next treat every
    // caller's catch block as swallowing its dynamic-rendering signal.
    const db = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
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
