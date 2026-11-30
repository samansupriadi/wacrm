import { describe, expect, it, vi } from 'vitest';

import {
  buildReminderEmail,
  classifyReminder,
  cycleEnd,
  type ReminderSub,
} from './reminders';
import { renderInvoicePdf } from './invoice-pdf';
import { buildPdf, PdfPage, textWidth, toLatin1 } from '@/lib/pdf/simple-pdf';
import { escapeHtml, renderEmailLayout, sendEmail } from '@/lib/email/send';

const NOW = new Date('2026-11-30T12:00:00Z');
const inDays = (d: number) =>
  new Date(NOW.getTime() + d * 86_400_000).toISOString();

function sub(over: Partial<ReminderSub>): ReminderSub {
  return {
    account_id: 'a',
    plan_id: 'pro',
    status: 'trialing',
    trial_ends_at: null,
    current_period_end: null,
    reminder_sent_for: null,
    expired_sent_for: null,
    ...over,
  };
}

describe('classifyReminder', () => {
  it('uses the trial end for trials and the period end for paid plans', () => {
    expect(cycleEnd(sub({ trial_ends_at: inDays(2) }))).toBe(inDays(2));
    expect(
      cycleEnd(
        sub({
          status: 'active',
          current_period_end: inDays(2),
          trial_ends_at: inDays(9),
        })
      )
    ).toBe(inDays(2));
    expect(
      cycleEnd(sub({ status: 'suspended', trial_ends_at: inDays(2) }))
    ).toBeNull();
  });

  it('sends "ending" within 3 days, once per end date', () => {
    expect(classifyReminder(sub({ trial_ends_at: inDays(2) }), NOW)).toBe(
      'ending'
    );
    expect(classifyReminder(sub({ trial_ends_at: inDays(5) }), NOW)).toBeNull();
    expect(
      classifyReminder(
        sub({ trial_ends_at: inDays(2), reminder_sent_for: inDays(2) }),
        NOW
      )
    ).toBeNull();
    // a renewal moves the end date → eligible again
    expect(
      classifyReminder(
        sub({ trial_ends_at: inDays(2), reminder_sent_for: inDays(-28) }),
        NOW
      )
    ).toBe('ending');
  });

  it('sends "expired" within a week after the end, once', () => {
    expect(classifyReminder(sub({ trial_ends_at: inDays(-1) }), NOW)).toBe(
      'expired'
    );
    expect(
      classifyReminder(sub({ trial_ends_at: inDays(-10) }), NOW)
    ).toBeNull();
    expect(
      classifyReminder(
        sub({ trial_ends_at: inDays(-1), expired_sent_for: inDays(-1) }),
        NOW
      )
    ).toBeNull();
  });

  it('treats equal instants in different ISO spellings as the same', () => {
    const end = '2026-12-01T00:00:00Z';
    expect(
      classifyReminder(
        sub({
          trial_ends_at: end,
          reminder_sent_for: '2026-12-01T00:00:00+00:00',
        }),
        NOW
      )
    ).toBeNull();
  });

  it('ignores subscriptions without an end date', () => {
    expect(
      classifyReminder(sub({ status: 'active', current_period_end: null }), NOW)
    ).toBeNull();
  });
});

describe('reminder email', () => {
  it('renders subject, link and escaped names', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://app.example.com/';
    const mail = buildReminderEmail({
      kind: 'ending',
      trial: true,
      planName: 'Pro',
      accountName: 'Toko <Maju> & Jaya',
      endsAt: inDays(2),
      now: NOW,
    });
    expect(mail.subject).toContain('Pro');
    expect(mail.subject).toContain('2');
    expect(mail.html).toContain('https://app.example.com/settings?tab=billing');
    expect(mail.html).toContain('Toko &lt;Maju&gt; &amp; Jaya');
    expect(mail.html).not.toContain('<Maju>');
    expect(mail.text).toContain('Toko <Maju> & Jaya');
  });

  it('escapes every HTML-significant character', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;'
    );
    const { html } = renderEmailLayout({
      brand: 'B',
      heading: '<h>',
      paragraphs: ['p'],
      footer: 'f',
    });
    expect(html).toContain('&lt;h&gt;');
  });
});

describe('sendEmail', () => {
  it('skips cleanly when not configured', async () => {
    const f = vi.fn();
    const prev = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;
    const r = await sendEmail(
      { to: ['a@b.co'], subject: 's', html: 'h', text: 't' },
      f
    );
    expect(r).toEqual({ sent: false, reason: 'not_configured' });
    expect(f).not.toHaveBeenCalled();
    if (prev !== undefined) process.env.RESEND_API_KEY = prev;
  });

  it('posts de-duplicated recipients to Resend', async () => {
    process.env.RESEND_API_KEY = 're_test';
    process.env.EMAIL_FROM = 'Billing <b@example.com>';
    const f = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: 'em_1' }), { status: 200 })
      );
    const r = await sendEmail(
      {
        to: ['a@b.co', ' a@b.co', 'c@d.co'],
        subject: 's',
        html: 'h',
        text: 't',
      },
      f
    );
    expect(r).toEqual({ sent: true, id: 'em_1' });
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer re_test'
    );
    expect(JSON.parse(String(init.body)).to).toEqual(['a@b.co', 'c@d.co']);
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
  });
});

/** Re-parse the xref table and check every offset points at "N 0 obj". */
function assertValidPdf(buf: Buffer) {
  const s = buf.toString('latin1');
  expect(s.startsWith('%PDF-1.4')).toBe(true);
  expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(s)![1]);
  expect(s.slice(startxref, startxref + 4)).toBe('xref');
  const entries = s
    .slice(startxref)
    .split('\n')
    .slice(3)
    .filter((l) => / n $/.test(l));
  entries.forEach((line, i) => {
    const off = Number(line.slice(0, 10));
    expect(s.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
  });
  for (const m of s.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = m.index! + m[0].length;
    expect(s.slice(start + Number(m[1]), start + Number(m[1]) + 10)).toBe(
      '\nendstream'
    );
  }
}

describe('simple PDF writer', () => {
  it('produces a structurally valid file with correct xref offsets', () => {
    const p = new PdfPage()
      .text('Hello (world) \\ é — ok', 50, 800)
      .line(50, 790, 300, 790)
      .rect(50, 700, 100, 50, [1, 0, 0]);
    assertValidPdf(buildPdf([p], { title: 'Test' }));
  });

  it('transliterates text outside Latin-1 and measures width', () => {
    expect(toLatin1('Rp 149.000 — ✓')).toBe('Rp 149.000 - ?');
    expect(textWidth('0000', 10)).toBeCloseTo(22.24, 2);
    expect(textWidth('A', 10, 'bold')).toBeGreaterThan(textWidth('A', 10));
  });

  it('renders a paid invoice', () => {
    process.env.BILLING_COMPANY_NAME = 'PT Kontak Maju';
    process.env.BILLING_COMPANY_TAX_ID = '01.234.567.8-901.000';
    const pdf = renderInvoicePdf({
      invoiceNumber: 'INV-2026-000007',
      orderId: 'SUB-abc-1',
      paidAt: '2026-11-30T03:00:00Z',
      planName: 'Pro',
      months: 12,
      amountIdr: 3_990_000,
      paymentType: 'qris',
      customerName: 'Toko (Maju) Jaya',
      customerEmail: 'owner@example.com',
    });
    assertValidPdf(pdf);
    const s = pdf.toString('latin1');
    expect(s).toContain('INV-2026-000007');
    expect(s).toContain('PT Kontak Maju');
    expect(s).toContain('NPWP: 01.234.567.8-901.000');
    expect(s).toContain('Toko \\(Maju\\) Jaya');
    expect(s).toContain('QRIS');
    expect(s).toMatch(/Rp.3\.990\.000/);
    delete process.env.BILLING_COMPANY_NAME;
    delete process.env.BILLING_COMPANY_TAX_ID;
  });
});
