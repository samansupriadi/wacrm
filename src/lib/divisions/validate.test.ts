import { describe, expect, it } from 'vitest';
import { parseDivisionInput, parseMemberIds } from './validate';

const U1 = '0f8fad5b-d9cb-469f-a165-70867728950e';
const U2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

describe('parseDivisionInput', () => {
  it('requires a name on create and trims it', () => {
    expect(parseDivisionInput({ name: '  Sales ' }, { partial: false })).toEqual({ ok: true, value: { name: 'Sales' } });
    expect(parseDivisionInput({}, { partial: false })).toEqual({ ok: false, error: 'name_required' });
    expect(parseDivisionInput({ name: 'x'.repeat(81) }, { partial: false })).toEqual({ ok: false, error: 'name_too_long' });
  });

  it('accepts partial updates and validates the mask flag', () => {
    expect(parseDivisionInput({ mask_contacts: true }, { partial: true })).toEqual({ ok: true, value: { mask_contacts: true } });
    expect(parseDivisionInput({ mask_contacts: 'yes' }, { partial: true })).toEqual({ ok: false, error: 'invalid_mask' });
    expect(parseDivisionInput([], { partial: true })).toEqual({ ok: false, error: 'invalid_body' });
  });
});

describe('parseMemberIds', () => {
  it('dedupes valid ids and allows an empty set', () => {
    expect(parseMemberIds({ user_ids: [U1, U2, U1] })).toEqual({ ok: true, ids: [U1, U2] });
    expect(parseMemberIds({ user_ids: [] })).toEqual({ ok: true, ids: [] });
  });

  it('rejects malformed payloads instead of dropping entries', () => {
    expect(parseMemberIds({ user_ids: [U1, 'nope'] })).toEqual({ ok: false, error: 'invalid_members' });
    expect(parseMemberIds({})).toEqual({ ok: false, error: 'invalid_members' });
  });
});
