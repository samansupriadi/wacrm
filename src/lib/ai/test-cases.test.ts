import { describe, expect, it } from 'vitest';
import { evaluateTestCase, normalizeText, parseKeywords, parseTestCaseInput } from './test-cases';

describe('normalizeText / parseKeywords', () => {
  it('ignores case, accents and extra spaces', () => {
    expect(normalizeText('  Café   ONGKIR ')).toBe('cafe ongkir');
  });

  it('accepts arrays or comma lists and dedupes', () => {
    expect(parseKeywords('ongkir, Gratis , ,ONGKIR')).toEqual(['ongkir', 'Gratis']);
    expect(parseKeywords(['a', 3, 'b'])).toEqual(['a', 'b']);
    expect(parseKeywords(undefined)).toEqual([]);
  });
});

describe('parseTestCaseInput', () => {
  it('validates the question and keyword limits', () => {
    expect(parseTestCaseInput({ question: ' Jam buka? ', expected_keywords: '08.00, 17.00' })).toEqual({
      ok: true,
      value: { question: 'Jam buka?', expected_keywords: ['08.00', '17.00'], expect_handoff: false },
    });
    expect(parseTestCaseInput({ question: '' })).toEqual({ ok: false, error: 'question_required' });
    expect(parseTestCaseInput({ question: 'q', expected_keywords: Array.from({ length: 11 }, (_, i) => `k${i}`) })).toEqual({
      ok: false,
      error: 'too_many_keywords',
    });
    expect(parseTestCaseInput(null)).toEqual({ ok: false, error: 'invalid_body' });
  });
});

describe('evaluateTestCase', () => {
  it('passes when every keyword appears and the agent answered', () => {
    expect(
      evaluateTestCase({ reply: 'Kami buka pukul 08.00 sampai 17.00.', handoff: false }, { expected_keywords: ['08.00', '17.00'], expect_handoff: false }),
    ).toEqual({ passed: true, missing: [], handoffMismatch: false });
  });

  it('reports missing keywords and unexpected handoffs', () => {
    expect(
      evaluateTestCase({ reply: 'Kami buka pukul 08.00.', handoff: false }, { expected_keywords: ['08.00', '17.00'], expect_handoff: false }),
    ).toEqual({ passed: false, missing: ['17.00'], handoffMismatch: false });
    expect(evaluateTestCase({ reply: '', handoff: true }, { expected_keywords: [], expect_handoff: false }).handoffMismatch).toBe(true);
  });

  it('expects a handoff for out-of-scope questions', () => {
    expect(evaluateTestCase({ reply: '', handoff: true }, { expected_keywords: [], expect_handoff: true }).passed).toBe(true);
    expect(evaluateTestCase({ reply: 'Tentu!', handoff: false }, { expected_keywords: [], expect_handoff: true }).passed).toBe(false);
  });
});
