// ============================================================
// /api/billing/midtrans/notification — Midtrans HTTP notification.
//
// Public (no session): authenticity comes from `signature_key`, and
// the status we act on is re-read from Midtrans' Status API, so a
// forged or replayed body can at most trigger a harmless re-check.
//
// Configure in Midtrans Dashboard → Settings → Payment → Notification
// URL: https://<your host>/api/billing/midtrans/notification
//
// Always answers 200 once the signature checks out (even for unknown
// orders) so Midtrans stops retrying; answers 4xx/5xx only when a
// retry could help.
// ============================================================

import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  amountMatches,
  fetchTransactionStatus,
  mapTransactionStatus,
  midtransConfig,
  verifyNotificationSignature,
  type MidtransStatus,
} from '@/lib/billing/midtrans';

export async function POST(request: Request) {
  const cfg = midtransConfig();
  if (!cfg) {
    return NextResponse.json(
      { error: 'payments not configured' },
      { status: 503 }
    );
  }

  const body = (await request
    .json()
    .catch(() => null)) as Partial<MidtransStatus> | null;
  if (!body || !verifyNotificationSignature(body, cfg.serverKey)) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }
  const orderId = body.order_id as string;

  const db = supabaseAdmin();
  const { data: invoice, error } = await db
    .from('billing_invoices')
    .select('id, amount_idr, status')
    .eq('order_id', orderId)
    .maybeSingle();
  if (error) {
    console.error('[midtrans notification] invoice lookup failed:', error);
    return NextResponse.json({ error: 'lookup failed' }, { status: 500 });
  }
  if (!invoice) {
    // Not ours (e.g. another app on the same Midtrans merchant).
    return NextResponse.json({ ok: true, ignored: 'unknown order' });
  }
  if (invoice.status === 'paid') {
    return NextResponse.json({ ok: true, already: 'paid' });
  }

  // Authoritative re-read. If Midtrans is unreachable, ask for a retry.
  const status = await fetchTransactionStatus(cfg, orderId);
  if (!status) {
    return NextResponse.json({ error: 'status check failed' }, { status: 502 });
  }

  const outcome = mapTransactionStatus(
    status.transaction_status,
    status.fraud_status
  );
  const raw = status as unknown as Record<string, unknown>;

  if (outcome === 'paid') {
    if (!amountMatches(status.gross_amount, invoice.amount_idr)) {
      console.error('[midtrans notification] amount mismatch', {
        orderId,
        expected: invoice.amount_idr,
        got: status.gross_amount,
      });
      await db
        .from('billing_invoices')
        .update({
          status: 'failed',
          provider_status: 'amount_mismatch',
          raw_notification: raw,
        })
        .eq('id', invoice.id);
      return NextResponse.json({ ok: true, ignored: 'amount mismatch' });
    }
    const { error: rpcErr } = await db.rpc('apply_paid_invoice', {
      target_invoice_id: invoice.id,
      p_provider_status: status.transaction_status,
      p_payment_type: status.payment_type ?? null,
      p_raw: raw,
    });
    if (rpcErr) {
      console.error(
        '[midtrans notification] apply_paid_invoice failed:',
        rpcErr
      );
      return NextResponse.json({ error: 'apply failed' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, status: 'paid' });
  }

  if (outcome === 'ignore') {
    await db
      .from('billing_invoices')
      .update({
        provider_status: status.transaction_status,
        raw_notification: raw,
      })
      .eq('id', invoice.id);
    return NextResponse.json({ ok: true, ignored: status.transaction_status });
  }

  await db
    .from('billing_invoices')
    .update({
      status: outcome,
      provider_status: status.transaction_status,
      payment_type: status.payment_type ?? null,
      raw_notification: raw,
    })
    .eq('id', invoice.id)
    .neq('status', 'paid');
  return NextResponse.json({ ok: true, status: outcome });
}
