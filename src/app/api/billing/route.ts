// ============================================================
// /api/billing
//
//   GET — the caller's subscription, effective plan, usage, the public
//         plan list, and (admins+) recent invoices. Any member.
// ============================================================

import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { hasMinRole } from '@/lib/auth/roles';
import { getEntitlements, getUsage, listPlans } from '@/lib/billing/server';
import { currentUserIsPlatformAdmin } from '@/lib/billing/platform-admin';
import { midtransConfig } from '@/lib/billing/midtrans';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const db = supabaseAdmin();
    const isAdmin = hasMinRole(ctx.role, 'admin');

    const [entitlements, usage, plans, invoices, platformAdmin] =
      await Promise.all([
        getEntitlements(ctx.accountId, db),
        getUsage(ctx.accountId, db),
        listPlans(db, { publicOnly: true }),
        isAdmin
          ? db
              .from('billing_invoices')
              .select(
                'id, plan_id, months, amount_idr, status, order_id, invoice_number, redirect_url, payment_type, paid_at, created_at'
              )
              .eq('account_id', ctx.accountId)
              .order('created_at', { ascending: false })
              .limit(20)
              .then(({ data }) => data ?? [])
          : Promise.resolve([]),
        currentUserIsPlatformAdmin(),
      ]);

    return NextResponse.json({
      subscription: entitlements.subscription,
      subscribedPlan: entitlements.subscribedPlan,
      plan: entitlements.plan,
      suspended: entitlements.suspended,
      usage,
      plans,
      invoices,
      canManageBilling: isAdmin,
      paymentsEnabled: midtransConfig() !== null,
      isPlatformAdmin: platformAdmin,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
