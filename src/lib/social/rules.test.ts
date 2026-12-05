import { describe, expect, it } from 'vitest';

import {
  parseRuleInput,
  pickRule,
  renderTemplate,
  ruleMatches,
  type CommentRule,
  type RuleComment,
} from './rules';

const now = Date.parse('2026-12-05T10:00:00Z');
const rule = (p: Partial<CommentRule> = {}): CommentRule => ({
  id: 'r1',
  name: 'Info',
  social_account_ids: [],
  object_id: null,
  keywords: ['harga', 'info'],
  reply_text: 'Cek DM ya {name}',
  dm_text: '',
  active: true,
  created_at: '2026-12-01T00:00:00Z',
  ...p,
});
const comment = (p: Partial<RuleComment> = {}): RuleComment => ({
  social_account_id: 'a1',
  object_id: 'm1',
  text: 'Berapa HARGA-nya kak?',
  author_name: 'Siti Aminah',
  commented_at: '2026-12-05T09:00:00Z',
  parent_external_id: null,
  ...p,
});

describe('ruleMatches', () => {
  it('matches keywords case-insensitively', () => {
    expect(ruleMatches(rule(), comment(), now)).toBe(true);
    expect(ruleMatches(rule(), comment({ text: 'cakep' }), now)).toBe(false);
    expect(
      ruleMatches(rule({ keywords: [] }), comment({ text: 'cakep' }), now)
    ).toBe(true);
  });

  it('respects account, post, activity, thread and age', () => {
    expect(
      ruleMatches(rule({ social_account_ids: ['a2'] }), comment(), now)
    ).toBe(false);
    expect(ruleMatches(rule({ object_id: 'm2' }), comment(), now)).toBe(false);
    expect(ruleMatches(rule({ active: false }), comment(), now)).toBe(false);
    expect(ruleMatches(rule(), comment({ parent_external_id: 'x' }), now)).toBe(
      false
    );
    expect(
      ruleMatches(
        rule(),
        comment({ commented_at: '2026-11-20T00:00:00Z' }),
        now
      )
    ).toBe(false);
    // Written before the rule existed.
    expect(
      ruleMatches(rule({ created_at: '2026-12-05T09:30:00Z' }), comment(), now)
    ).toBe(false);
  });

  it('picks the oldest matching rule', () => {
    const a = rule({ id: 'new', created_at: '2026-12-02T00:00:00Z' });
    const b = rule({ id: 'old', created_at: '2026-11-30T00:00:00Z' });
    expect(pickRule([a, b], comment(), now)?.id).toBe('old');
  });
});

describe('renderTemplate', () => {
  it('uses the first name and tidies spacing', () => {
    expect(renderTemplate('Halo {name}, cek DM!', 'Siti Aminah')).toBe(
      'Halo Siti, cek DM!'
    );
    expect(renderTemplate('Halo {name}, cek DM!', '')).toBe('Halo, cek DM!');
  });
});

describe('parseRuleInput', () => {
  it('normalizes keywords and requires an action', () => {
    const r = parseRuleInput({
      name: ' Katalog ',
      keywords: ['Harga', 'harga ', '', 'INFO'],
      reply_text: 'ok',
    });
    expect(r).toMatchObject({
      ok: true,
      value: { name: 'Katalog', keywords: ['harga', 'info'], active: true },
    });
    expect(parseRuleInput({ name: 'x' })).toEqual({
      ok: false,
      error: 'actionRequired',
    });
    expect(parseRuleInput({ name: '', dm_text: 'x' })).toEqual({
      ok: false,
      error: 'nameRequired',
    });
    expect(
      parseRuleInput({ name: 'x', dm_text: 'x', social_account_ids: ['nope'] })
    ).toEqual({ ok: false, error: 'badRequest' });
  });
});
