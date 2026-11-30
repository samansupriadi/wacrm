// ============================================================
// Paid-invoice PDF (one A4 page) for Settings → Plan & billing.
//
// Seller details come from env so each SaaS operator prints their own:
//   BILLING_COMPANY_NAME     — defaults to the brand name
//   BILLING_COMPANY_ADDRESS  — multi-line; use "\n" or "|" as separators
//   BILLING_COMPANY_TAX_ID   — NPWP, printed when set
//   BILLING_INVOICE_NOTE     — e.g. "Harga sudah termasuk PPN 11%."
// ============================================================

import { getT } from '@/lib/i18n/translate';
import { appName, supportEmail } from '@/lib/brand';
import { buildPdf, A4, PdfPage, type Rgb } from '@/lib/pdf/simple-pdf';
import { formatIdr } from './plans';

export interface InvoicePdfData {
  invoiceNumber: string;
  orderId: string;
  paidAt: string;
  planName: string;
  months: number;
  amountIdr: number;
  paymentType: string | null;
  customerName: string;
  customerEmail: string | null;
}

const PRIMARY: Rgb = [0.486, 0.227, 0.929];
const MUTED: Rgb = [0.4, 0.45, 0.53];
const WHITE: Rgb = [1, 1, 1];

function sellerLines(): string[] {
  const name = process.env.BILLING_COMPANY_NAME?.trim() || appName();
  const address = (process.env.BILLING_COMPANY_ADDRESS ?? '')
    .split(/\\n|\n|\|/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out = [name, ...address];
  const tax = process.env.BILLING_COMPANY_TAX_ID?.trim();
  if (tax) out.push(`NPWP: ${tax}`);
  const email = supportEmail();
  if (email) out.push(email);
  return out;
}

function paymentLabel(type: string | null): string {
  if (!type) return '-';
  const map: Record<string, string> = {
    qris: 'QRIS',
    gopay: 'GoPay',
    shopeepay: 'ShopeePay',
    bank_transfer: 'Bank transfer (VA)',
    echannel: 'Mandiri Bill',
    permata: 'Permata VA',
    credit_card: 'Credit card',
    cstore: 'Retail outlet',
  };
  return map[type] ?? type;
}

export function renderInvoicePdf(d: InvoicePdfData): Buffer {
  const t = getT('Billing.invoicePdf');
  const locale = process.env.NEXT_PUBLIC_APP_LOCALE || 'en';
  const date = new Date(d.paidAt).toLocaleDateString(locale, {
    dateStyle: 'long',
    timeZone: 'Asia/Jakarta',
  });
  const amount = formatIdr(d.amountIdr);

  const L = 50;
  const R = A4.width - 50;
  const p = new PdfPage();

  // Header band
  p.rect(0, A4.height - 110, A4.width, 110, PRIMARY);
  p.text(appName(), L, A4.height - 58, {
    size: 22,
    font: 'bold',
    color: WHITE,
  });
  p.text(t('title'), R, A4.height - 58, {
    size: 22,
    font: 'bold',
    color: WHITE,
    align: 'right',
  });
  p.text(d.invoiceNumber, R, A4.height - 80, {
    size: 11,
    color: WHITE,
    align: 'right',
  });

  // Seller (left) + invoice meta (right)
  let y = A4.height - 150;
  p.text(t('from'), L, y, { size: 9, font: 'bold', color: MUTED });
  sellerLines().forEach((line, i) => {
    p.text(line, L, y - 16 - i * 14, {
      size: 10,
      font: i === 0 ? 'bold' : 'regular',
    });
  });

  const meta: [string, string][] = [
    [t('invoiceNumber'), d.invoiceNumber],
    [t('date'), date],
    [t('orderId'), d.orderId],
    [t('paymentMethod'), paymentLabel(d.paymentType)],
    [t('status'), t('paid')],
  ];
  meta.forEach(([k, v], i) => {
    const yy = y - i * 16;
    p.text(k, R - 235, yy, { size: 9, color: MUTED });
    p.text(v, R, yy, {
      size: 9,
      font: k === t('status') ? 'bold' : 'regular',
      align: 'right',
    });
  });

  // Bill to
  y -= 120;
  p.text(t('billTo'), L, y, { size: 9, font: 'bold', color: MUTED });
  p.text(d.customerName || '-', L, y - 16, { size: 11, font: 'bold' });
  if (d.customerEmail) p.text(d.customerEmail, L, y - 31, { size: 10 });

  // Line items
  y -= 75;
  p.rect(L, y - 6, R - L, 24, [0.95, 0.96, 0.98]);
  p.text(t('description'), L + 10, y + 2, {
    size: 9,
    font: 'bold',
    color: MUTED,
  });
  p.text(t('period'), R - 170, y + 2, { size: 9, font: 'bold', color: MUTED });
  p.text(t('amount'), R - 10, y + 2, {
    size: 9,
    font: 'bold',
    color: MUTED,
    align: 'right',
  });

  y -= 30;
  p.text(t('lineItem', { brand: appName(), plan: d.planName }), L + 10, y, {
    size: 10,
  });
  p.text(t('months', { months: d.months }), R - 170, y, { size: 10 });
  p.text(amount, R - 10, y, { size: 10, align: 'right' });
  if (d.months === 12) {
    p.text(t('yearlyNote'), L + 10, y - 14, { size: 8, color: MUTED });
  }

  y -= 30;
  p.line(L, y, R, y);
  y -= 22;
  p.text(t('total'), R - 170, y, { size: 12, font: 'bold' });
  p.text(amount, R - 10, y, { size: 12, font: 'bold', align: 'right' });

  // Notes + footer
  y -= 50;
  const note = process.env.BILLING_INVOICE_NOTE?.trim();
  if (note) {
    p.text(note, L, y, { size: 9, color: MUTED });
    y -= 16;
  }
  p.text(t('paidNote'), L, y, { size: 9, color: MUTED });
  p.text(t('thanks'), L, 60, { size: 10, font: 'bold', color: PRIMARY });
  p.text(t('generated'), L, 44, { size: 8, color: MUTED });

  return buildPdf([p], { title: `${t('title')} ${d.invoiceNumber}` });
}
