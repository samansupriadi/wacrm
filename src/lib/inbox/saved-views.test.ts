import { describe, expect, it } from 'vitest';
import { EMPTY_VIEW_FILTERS, normalizeViewFilters, parseViewInput, sameViewFilters } from './saved-views';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';

describe('normalizeViewFilters', () => {
  it('keeps valid fields', () => {
    expect(normalizeViewFilters({ filter: 'unassigned', tagIds: [T1, T1, T2], company: ' Acme ', division: 'none' })).toEqual({
      filter: 'unassigned',
      tagIds: [T1, T2],
      company: 'Acme',
      division: 'none',
    });
  });
  it('drops bad fields', () => {
    expect(normalizeViewFilters({ filter: 'bogus', tagIds: ['x', 3], company: '  ', division: 'nope' })).toEqual(EMPTY_VIEW_FILTERS);
    expect(normalizeViewFilters(null)).toEqual(EMPTY_VIEW_FILTERS);
  });
});

describe('parseViewInput', () => {
  it('validates name and filters', () => {
    expect(parseViewInput({ name: '  ', filters: {} })).toEqual({ ok: false, error: 'name_required' });
    expect(parseViewInput({ name: 'x'.repeat(61), filters: {} })).toEqual({ ok: false, error: 'name_too_long' });
    expect(parseViewInput({ name: 'A', filters: [] })).toEqual({ ok: false, error: 'invalid_filters' });
    expect(parseViewInput({ name: ' Zakat ', filters: { filter: 'waiting', tagIds: [T1] } })).toEqual({
      ok: true,
      value: { name: 'Zakat', filters: { filter: 'waiting', tagIds: [T1], company: null, division: null } },
    });
  });
});

describe('sameViewFilters', () => {
  it('ignores tag order', () => {
    const a = { ...EMPTY_VIEW_FILTERS, tagIds: [T1, T2] };
    expect(sameViewFilters(a, { ...EMPTY_VIEW_FILTERS, tagIds: [T2, T1] })).toBe(true);
    expect(sameViewFilters(a, { ...EMPTY_VIEW_FILTERS, tagIds: [T1] })).toBe(false);
    expect(sameViewFilters(EMPTY_VIEW_FILTERS, { ...EMPTY_VIEW_FILTERS, filter: 'unread' })).toBe(false);
  });
});
