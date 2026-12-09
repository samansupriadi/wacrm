import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RATE_CARD,
  estimateBroadcastCost,
  rateCardFromRow,
  buildCategoryLookup,
  parseRate,
  rate,
  summarizeCampaignCosts,
  toCategory,
  type CampaignBroadcast,
} from './campaign-cost';

function bc(id: string, patch: Partial<CampaignBroadcast> = {}): CampaignBroadcast {
  return {
    id,
    name: `Campaign ${id}`,
    template_name: 'promo',
    template_language: 'id',
    status: 'sent',
    total_recipients: 100,
    sent_count: 95,
    delivered_count: 90,
    read_count: 60,
    replied_count: 5,
    failed_count: 5,
    created_at: '2026-12-01T00:00:00Z',
    ...patch,
  };
}

const templates = [
  { name: 'promo', language: 'id', category: 'MARKETING' },
  { name: 'receipt', language: 'id', category: 'Utility' },
  { name: 'receipt', language: 'en', category: 'Utility' },
];

describe('toCategory / buildCategoryLookup', () => {
  it('normalises Meta casing', () => {
    expect(toCategory('UTILITY')).toBe('Utility');
    expect(toCategory('other')).toBeNull();
  });

  it('matches name + language, then name only', () => {
    const lookup = buildCategoryLookup(templates);
    expect(lookup('promo', 'id')).toBe('Marketing');
    expect(lookup('receipt', 'pt_BR')).toBe('Utility');
    expect(lookup('gone', 'id')).toBeNull();
  });
});

describe('summarizeCampaignCosts', () => {
  it('prices delivered messages by template category', () => {
    const summary = summarizeCampaignCosts(
      [bc('a'), bc('b', { template_name: 'receipt', delivered_count: 10 })],
      templates,
      DEFAULT_RATE_CARD,
    );
    expect(summary.rows.map((r) => [r.category, r.cost])).toEqual([
      ['Marketing', 52769.7],
      ['Utility', 3566.5],
    ]);
    expect(summary.totals.cost).toBe(56336.2);
    expect(summary.totals.delivered).toBe(100);
    expect(summary.byCategory.Utility).toEqual({ delivered: 10, cost: 3566.5 });
  });

  it('prices unknown templates at the marketing rate and skips drafts', () => {
    const summary = summarizeCampaignCosts(
      [bc('a', { template_name: 'gone', delivered_count: 2 }), bc('d', { status: 'draft' })],
      templates,
      DEFAULT_RATE_CARD,
    );
    expect(summary.rows).toHaveLength(1);
    expect(summary.rows[0]).toMatchObject({ category: null, rate: 586.33, cost: 1172.66 });
    expect(summary.byCategory.unknown.delivered).toBe(2);
    expect(summary.totals.campaigns).toBe(1);
  });
});

describe('rate / parseRate', () => {
  it('computes one-decimal percentages and guards zero', () => {
    expect(rate(896, 1000)).toBe(89.6);
    expect(rate(1, 0)).toBe(0);
  });

  it('accepts comma or dot decimals', () => {
    expect(parseRate('356,65')).toBe(356.65);
    expect(parseRate(' 586.33 ')).toBe(586.33);
    expect(parseRate('-1')).toBeNull();
    expect(parseRate('abc')).toBeNull();
    expect(parseRate('1.23456')).toBeNull();
  });
});

describe('rateCardFromRow / estimateBroadcastCost', () => {
  it('parses NUMERIC strings and falls back on bad values', () => {
    expect(
      rateCardFromRow({
        wa_rate_currency: 'IDR',
        wa_rate_marketing: '600.5000',
        wa_rate_utility: null,
        wa_rate_authentication: 'abc',
      }),
    ).toEqual({ currency: 'IDR', Marketing: 600.5, Utility: 356.65, Authentication: 356.65 });
    expect(rateCardFromRow(null)).toEqual(DEFAULT_RATE_CARD);
  });

  it('multiplies recipients by the category rate, Marketing when unknown', () => {
    expect(estimateBroadcastCost(100, 'UTILITY', DEFAULT_RATE_CARD)).toEqual({
      category: 'Utility',
      rate: 356.65,
      cost: 35665,
    });
    expect(estimateBroadcastCost(3, undefined, DEFAULT_RATE_CARD)).toEqual({
      category: 'Marketing',
      rate: 586.33,
      cost: 1758.99,
    });
    expect(estimateBroadcastCost(-5, 'Marketing', DEFAULT_RATE_CARD).cost).toBe(0);
  });
});
