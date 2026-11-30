import { describe, expect, it } from 'vitest';

import {
  atLimit,
  checkoutAmount,
  chargedMonths,
  daysUntil,
  effectivePlanId,
  formatIdr,
  isBillingPeriod,
} from './plans';
import {
  amountMatches,
  buildSnapPayload,
  expectedSignature,
  mapTransactionStatus,
  newOrderId,
  verifyNotificationSignature,
} from './midtrans';
import { planLimitFromError } from './limits';
import { isPlatformAdminEmail } from './server';
import { brandMessages } from '@/lib/brand';

const NOW = new Date('2026-11-30T12:00:00Z');
const FUTURE = '2026-12-15T00:00:00Z';
const PAST = '2026-11-01T00:00:00Z';

describe('effectivePlanId', () => {
  it('falls back to free without a subscription', () => {
    expect(effectivePlanId(null, NOW)).toBe('free');
  });

  it('keeps the plan during a running trial and drops it after', () => {
    const base = {
      plan_id: 'pro',
      status: 'trialing' as const,
      current_period_end: null,
    };
    expect(effectivePlanId({ ...base, trial_ends_at: FUTURE }, NOW)).toBe(
      'pro'
    );
    expect(effectivePlanId({ ...base, trial_ends_at: PAST }, NOW)).toBe('free');
  });

  it('keeps an active plan until the period ends; null end = no expiry', () => {
    const base = {
      plan_id: 'starter',
      status: 'active' as const,
      trial_ends_at: null,
    };
    expect(effectivePlanId({ ...base, current_period_end: FUTURE }, NOW)).toBe(
      'starter'
    );
    expect(effectivePlanId({ ...base, current_period_end: PAST }, NOW)).toBe(
      'free'
    );
    expect(effectivePlanId({ ...base, current_period_end: null }, NOW)).toBe(
      'starter'
    );
  });

  it('treats past_due, canceled and suspended as free', () => {
    for (const status of ['past_due', 'canceled', 'suspended'] as const) {
      expect(
        effectivePlanId(
          {
            plan_id: 'pro',
            status,
            trial_ends_at: FUTURE,
            current_period_end: FUTURE,
          },
          NOW
        )
      ).toBe('free');
    }
  });
});

describe('pricing', () => {
  it('charges 10 months for a yearly period', () => {
    expect(chargedMonths(12)).toBe(10);
    expect(chargedMonths(3)).toBe(3);
    expect(checkoutAmount({ price_monthly_idr: 149000 }, 12)).toBe(1_490_000);
    expect(checkoutAmount({ price_monthly_idr: 149000 }, 6)).toBe(894_000);
  });

  it('accepts only the offered periods', () => {
    expect(isBillingPeriod(1)).toBe(true);
    expect(isBillingPeriod(12)).toBe(true);
    expect(isBillingPeriod(2)).toBe(false);
    expect(isBillingPeriod('1')).toBe(false);
  });

  it('formats Rupiah without decimals', () => {
    expect(formatIdr(149000).replace(/\s/g, '')).toBe('Rp149.000');
  });

  it('counts days left and treats null limits as unlimited', () => {
    expect(daysUntil(FUTURE, NOW)).toBe(15);
    expect(daysUntil(PAST, NOW)).toBe(0);
    expect(daysUntil(null, NOW)).toBeNull();
    expect(atLimit(5, 5)).toBe(true);
    expect(atLimit(4, 5)).toBe(false);
    expect(atLimit(1e9, null)).toBe(false);
  });
});

describe('midtrans', () => {
  const KEY = 'SB-Mid-server-test';

  it('verifies notification signatures and rejects tampering', () => {
    const body = {
      order_id: 'SUB-1',
      status_code: '200',
      gross_amount: '149000.00',
      signature_key: expectedSignature('SUB-1', '200', '149000.00', KEY),
    };
    expect(verifyNotificationSignature(body, KEY)).toBe(true);
    expect(
      verifyNotificationSignature({ ...body, gross_amount: '1.00' }, KEY)
    ).toBe(false);
    expect(
      verifyNotificationSignature({ ...body, signature_key: '00' }, KEY)
    ).toBe(false);
    expect(verifyNotificationSignature({ order_id: 'SUB-1' }, KEY)).toBe(false);
  });

  it('maps transaction statuses', () => {
    expect(mapTransactionStatus('settlement')).toBe('paid');
    expect(mapTransactionStatus('capture', 'accept')).toBe('paid');
    expect(mapTransactionStatus('capture', 'challenge')).toBe('pending');
    expect(mapTransactionStatus('capture', 'deny')).toBe('failed');
    expect(mapTransactionStatus('pending')).toBe('pending');
    expect(mapTransactionStatus('expire')).toBe('expired');
    expect(mapTransactionStatus('cancel')).toBe('canceled');
    expect(mapTransactionStatus('refund')).toBe('ignore');
  });

  it('compares gross amounts as whole Rupiah', () => {
    expect(amountMatches('149000.00', 149000)).toBe(true);
    expect(amountMatches('149000.00', 150000)).toBe(false);
    expect(amountMatches('abc', 1)).toBe(false);
  });

  it('builds a Snap payload with truncated item names', () => {
    const p = buildSnapPayload({
      orderId: 'SUB-1',
      amount: 149000,
      itemId: 'starter-1m',
      itemName: 'x'.repeat(80),
      customerEmail: 'a@b.co',
      finishUrl: 'https://crm.example.com/settings?tab=billing',
    }) as {
      transaction_details: { gross_amount: number };
      item_details: { name: string; price: number }[];
      customer_details: { email: string };
      callbacks: { finish: string };
    };
    expect(p.transaction_details.gross_amount).toBe(149000);
    expect(p.item_details[0].name).toHaveLength(50);
    expect(p.item_details[0].price).toBe(149000);
    expect(p.customer_details.email).toBe('a@b.co');
    expect(p.callbacks.finish).toContain('tab=billing');
  });

  it('generates short, safe order ids', () => {
    const id = newOrderId(
      '123e4567-e89b-12d3-a456-426614174000',
      NOW,
      'ABCDEF'
    );
    expect(id).toBe('SUB-123e4567-20261130120000-ABCDEF');
    expect(id.length).toBeLessThanOrEqual(50);
    expect(newOrderId('123e4567-e89b-12d3-a456-426614174000')).toMatch(
      /^[A-Za-z0-9-]+$/
    );
  });
});

describe('planLimitFromError', () => {
  it('recognises the trigger errors from migration 061', () => {
    expect(
      planLimitFromError({
        message: 'plan_limit:contacts',
        hint: '500',
        code: 'P0001',
      })
    ).toEqual({
      kind: 'contacts',
      limit: 500,
    });
    expect(planLimitFromError({ message: 'plan_limit:broadcasts' })).toEqual({
      kind: 'broadcasts',
      limit: null,
    });
    expect(planLimitFromError({ message: 'duplicate key' })).toBeNull();
    expect(planLimitFromError({ message: 'plan_limit:other' })).toBeNull();
    expect(planLimitFromError(null)).toBeNull();
  });
});

describe('isPlatformAdminEmail', () => {
  it('matches the env list case-insensitively', () => {
    const prev = process.env.PLATFORM_ADMIN_EMAILS;
    process.env.PLATFORM_ADMIN_EMAILS = ' Owner@Example.com , ops@example.com';
    try {
      expect(isPlatformAdminEmail('owner@example.com')).toBe(true);
      expect(isPlatformAdminEmail('OPS@example.com')).toBe(true);
      expect(isPlatformAdminEmail('someone@example.com')).toBe(false);
      expect(isPlatformAdminEmail(null)).toBe(false);
    } finally {
      process.env.PLATFORM_ADMIN_EMAILS = prev;
    }
  });
});

describe('brandMessages', () => {
  it('replaces the brand token and strips ICU syntax from the name', () => {
    const out = brandMessages(
      { a: 'Join us on wacrm', b: { c: ['wacrm!'] }, d: 3 },
      'Kontak{Pro}'
    );
    expect(out).toEqual({
      a: 'Join us on KontakPro',
      b: { c: ['KontakPro!'] },
      d: 3,
    });
  });

  it('is a no-op for the default name', () => {
    const m = { a: 'wacrm' };
    expect(brandMessages(m, 'wacrm')).toBe(m);
  });
});
