import { describe, expect, it } from 'vitest';
import {
  LIST_DESCRIPTION_MAX,
  LIST_NAME_MAX,
  MEMBER_BATCH_MAX,
  parseContactIds,
  parseListInput,
} from './validate';

const uuid = (i: number) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`;

describe('parseListInput', () => {
  it('requires a trimmed name on create', () => {
    expect(parseListInput({ name: '  Donatur Tetap ' }, { partial: false })).toEqual({
      ok: true,
      value: { name: 'Donatur Tetap' },
    });
    expect(parseListInput({ name: '   ' }, { partial: false })).toEqual({ ok: false, error: 'name_required' });
    expect(parseListInput({}, { partial: false })).toEqual({ ok: false, error: 'name_required' });
  });

  it('only checks fields that are present on update', () => {
    expect(parseListInput({ description: ' hi ' }, { partial: true })).toEqual({
      ok: true,
      value: { description: 'hi' },
    });
    expect(parseListInput({}, { partial: true })).toEqual({ ok: true, value: {} });
    expect(parseListInput({ name: '' }, { partial: true })).toEqual({ ok: false, error: 'name_required' });
  });

  it('enforces the database length limits', () => {
    expect(parseListInput({ name: 'x'.repeat(LIST_NAME_MAX + 1) }, { partial: false })).toEqual({
      ok: false,
      error: 'name_too_long',
    });
    expect(
      parseListInput({ name: 'ok', description: 'x'.repeat(LIST_DESCRIPTION_MAX + 1) }, { partial: false }),
    ).toEqual({ ok: false, error: 'description_too_long' });
  });

  it('rejects non-object bodies', () => {
    expect(parseListInput([], { partial: false })).toEqual({ ok: false, error: 'invalid_body' });
    expect(parseListInput('x', { partial: true })).toEqual({ ok: false, error: 'invalid_body' });
  });
});

describe('parseContactIds', () => {
  it('keeps unique UUIDs and drops everything else', () => {
    expect(parseContactIds({ contact_ids: [uuid(1), uuid(1), 'nope', 5, uuid(2)] })).toEqual({
      ok: true,
      ids: [uuid(1), uuid(2)],
    });
  });

  it('requires at least one valid id', () => {
    expect(parseContactIds({ contact_ids: ['bad'] })).toEqual({ ok: false, error: 'contact_ids_required' });
    expect(parseContactIds({})).toEqual({ ok: false, error: 'contact_ids_required' });
    expect(parseContactIds(null)).toEqual({ ok: false, error: 'contact_ids_required' });
  });

  it('caps the batch size', () => {
    const ids = Array.from({ length: MEMBER_BATCH_MAX + 1 }, (_, i) => uuid(i));
    expect(parseContactIds({ contact_ids: ids })).toEqual({ ok: false, error: 'too_many_contact_ids' });
  });
});
