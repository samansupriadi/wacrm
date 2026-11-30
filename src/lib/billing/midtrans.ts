// ============================================================
// Midtrans Snap — payment gateway for subscription checkout.
//
// Flow
//   1. POST /api/billing/checkout creates a `billing_invoices` row and
//      calls `createSnapTransaction`. The browser is sent to the
//      returned `redirect_url` (Midtrans-hosted payment page: QRIS,
//      VA bank transfer, e-wallets, cards…).
//   2. Midtrans POSTs the HTTP notification to
//      /api/billing/midtrans/notification. We verify `signature_key`,
//      then re-read the authoritative status from the Status API
//      (never trust the body alone), and on settlement call the
//      `apply_paid_invoice` RPC.
//
// Env
//   MIDTRANS_SERVER_KEY      — required to take payments
//   MIDTRANS_IS_PRODUCTION   — "true" for live; anything else = sandbox
//
// Docs: https://docs.midtrans.com/reference/snap-api-overview
// ============================================================

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export interface MidtransConfig {
  serverKey: string;
  isProduction: boolean;
}

export function midtransConfig(): MidtransConfig | null {
  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!serverKey) return null;
  return {
    serverKey,
    isProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
  };
}

export function snapBaseUrl(cfg: MidtransConfig): string {
  return cfg.isProduction
    ? 'https://app.midtrans.com'
    : 'https://app.sandbox.midtrans.com';
}

export function coreApiBaseUrl(cfg: MidtransConfig): string {
  return cfg.isProduction
    ? 'https://api.midtrans.com'
    : 'https://api.sandbox.midtrans.com';
}

function authHeader(cfg: MidtransConfig): string {
  return `Basic ${Buffer.from(`${cfg.serverKey}:`).toString('base64')}`;
}

export interface SnapTransactionInput {
  orderId: string;
  amount: number;
  itemId: string;
  /** Midtrans truncates item names at 50 chars; we do it ourselves. */
  itemName: string;
  customerEmail?: string | null;
  customerName?: string | null;
  finishUrl?: string | null;
}

export interface SnapTransactionResult {
  token: string;
  redirect_url: string;
}

export function buildSnapPayload(
  input: SnapTransactionInput
): Record<string, unknown> {
  const amount = Math.round(input.amount);
  const payload: Record<string, unknown> = {
    transaction_details: { order_id: input.orderId, gross_amount: amount },
    item_details: [
      {
        id: input.itemId.slice(0, 50),
        price: amount,
        quantity: 1,
        name: input.itemName.slice(0, 50),
      },
    ],
    credit_card: { secure: true },
  };
  const customer: Record<string, string> = {};
  if (input.customerEmail) customer.email = input.customerEmail;
  if (input.customerName)
    customer.first_name = input.customerName.slice(0, 255);
  if (Object.keys(customer).length) payload.customer_details = customer;
  if (input.finishUrl) payload.callbacks = { finish: input.finishUrl };
  return payload;
}

export async function createSnapTransaction(
  cfg: MidtransConfig,
  input: SnapTransactionInput,
  fetchImpl: typeof fetch = fetch
): Promise<SnapTransactionResult> {
  const res = await fetchImpl(`${snapBaseUrl(cfg)}/snap/v1/transactions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: authHeader(cfg),
    },
    body: JSON.stringify(buildSnapPayload(input)),
  });
  const body = (await res.json().catch(() => null)) as {
    token?: string;
    redirect_url?: string;
    error_messages?: string[];
  } | null;
  if (!res.ok || !body?.token || !body.redirect_url) {
    const detail = body?.error_messages?.join('; ') ?? `HTTP ${res.status}`;
    throw new Error(`Midtrans Snap error: ${detail}`);
  }
  return { token: body.token, redirect_url: body.redirect_url };
}

export interface MidtransStatus {
  order_id: string;
  status_code: string;
  gross_amount: string;
  transaction_status: string;
  fraud_status?: string;
  payment_type?: string;
  signature_key?: string;
}

/** Authoritative status read (GET /v2/{order_id}/status). */
export async function fetchTransactionStatus(
  cfg: MidtransConfig,
  orderId: string,
  fetchImpl: typeof fetch = fetch
): Promise<MidtransStatus | null> {
  const res = await fetchImpl(
    `${coreApiBaseUrl(cfg)}/v2/${encodeURIComponent(orderId)}/status`,
    { headers: { Accept: 'application/json', Authorization: authHeader(cfg) } }
  );
  const body = (await res.json().catch(() => null)) as MidtransStatus | null;
  if (!res.ok || !body || typeof body.transaction_status !== 'string')
    return null;
  return body;
}

/**
 * signature_key = SHA512(order_id + status_code + gross_amount + server_key)
 * Compared in constant time.
 */
export function expectedSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  serverKey: string
): string {
  return createHash('sha512')
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest('hex');
}

export function verifyNotificationSignature(
  body: Partial<MidtransStatus>,
  serverKey: string
): boolean {
  if (
    typeof body.order_id !== 'string' ||
    typeof body.status_code !== 'string' ||
    typeof body.gross_amount !== 'string' ||
    typeof body.signature_key !== 'string'
  ) {
    return false;
  }
  const expected = Buffer.from(
    expectedSignature(
      body.order_id,
      body.status_code,
      body.gross_amount,
      serverKey
    ),
    'utf8'
  );
  const got = Buffer.from(body.signature_key.toLowerCase(), 'utf8');
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export type InvoiceOutcome =
  'paid' | 'pending' | 'failed' | 'expired' | 'canceled' | 'ignore';

/**
 * Map Midtrans transaction_status (+ fraud_status for cards) onto our
 * invoice status. Refund / chargeback are `ignore` — handle those by
 * hand in the admin panel; automatic downgrades on a disputed payment
 * are a business decision, not a webhook side effect.
 */
export function mapTransactionStatus(
  transactionStatus: string,
  fraudStatus?: string | null
): InvoiceOutcome {
  switch (transactionStatus) {
    case 'capture':
      if (fraudStatus === 'accept' || !fraudStatus) return 'paid';
      if (fraudStatus === 'challenge') return 'pending';
      return 'failed';
    case 'settlement':
      return 'paid';
    case 'pending':
      return 'pending';
    case 'deny':
    case 'failure':
      return 'failed';
    case 'cancel':
      return 'canceled';
    case 'expire':
      return 'expired';
    default:
      return 'ignore';
  }
}

/** Midtrans sends gross_amount as "149000.00"; compare as integers. */
export function amountMatches(
  grossAmount: string,
  expectedIdr: number
): boolean {
  const n = Number.parseFloat(grossAmount);
  return Number.isFinite(n) && Math.round(n) === Math.round(expectedIdr);
}

/** Order id: short, unique, ≤ 50 chars, [A-Za-z0-9-] only. */
export function newOrderId(
  accountId: string,
  now: Date = new Date(),
  rand: string = randomSuffix()
): string {
  const stamp = now
    .toISOString()
    .replace(/[-:TZ.]/g, '')
    .slice(0, 14);
  return `SUB-${accountId.replace(/-/g, '').slice(0, 8)}-${stamp}-${rand}`.slice(
    0,
    50
  );
}

function randomSuffix(): string {
  return randomBytes(4).toString('hex').toUpperCase();
}
