// ============================================================
// GET /api/billing/invoices/[id]/pdf — download a paid invoice.
//
// Admin+ of the invoice's account. The invoice is read through the
// caller's RLS-scoped client (billing_invoices_select_admins), so a
// foreign id is indistinguishable from a missing one (404).
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { getT } from '@/lib/i18n/translate';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { renderInvoicePdf } from '@/lib/billing/invoice-pdf';

const t = getT('Billing.errors');
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireRole('admin');
    const { id } = await params;
    if (!UUID_RE.test(id)) {
      return NextResponse.json(
        { error: t('invoiceNotFound') },
        { status: 404 }
      );
    }

    const { data: inv } = await ctx.supabase
      .from('billing_invoices')
      .select(
        'id, account_id, plan_id, months, amount_idr, status, order_id, invoice_number, payment_type, paid_at, created_by_user_id'
      )
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (!inv || inv.status !== 'paid' || !inv.invoice_number || !inv.paid_at) {
      return NextResponse.json(
        { error: t('invoiceNotFound') },
        { status: 404 }
      );
    }

    const db = supabaseAdmin();
    const [{ data: plan }, { data: payer }] = await Promise.all([
      db.from('plans').select('name').eq('id', inv.plan_id).maybeSingle(),
      inv.created_by_user_id
        ? db
            .from('profiles')
            .select('email')
            .eq('user_id', inv.created_by_user_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const pdf = renderInvoicePdf({
      invoiceNumber: inv.invoice_number,
      orderId: inv.order_id,
      paidAt: inv.paid_at,
      planName: (plan as { name?: string } | null)?.name ?? inv.plan_id,
      months: inv.months,
      amountIdr: Number(inv.amount_idr),
      paymentType: inv.payment_type,
      customerName: ctx.account.name,
      customerEmail: (payer as { email?: string } | null)?.email ?? null,
    });

    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${inv.invoice_number}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
