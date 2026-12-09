// ============================================================
// AI test cases (migration 076): a saved customer question plus what a
// good answer must contain (keywords) or that the agent should hand off.
// ============================================================

/** Most saved cases per account; the UI runs them one by one. */
export const TEST_CASES_MAX = 20;
export const TEST_QUESTION_MAX = 2000;
export const TEST_KEYWORDS_MAX = 10;
export const TEST_KEYWORD_LEN_MAX = 100;

export interface TestCaseInput {
  question: string;
  expected_keywords: string[];
  expect_handoff: boolean;
}

export type TestCaseInputError =
  | 'invalid_body'
  | 'question_required'
  | 'question_too_long'
  | 'too_many_keywords'
  | 'keyword_too_long';

/** Lower-case, strip accents, collapse whitespace — "Café  Ongkir" ≈ "cafe ongkir". */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Keywords come as an array or a comma-separated string. */
export function parseKeywords(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const keyword = item.trim();
    const key = normalizeText(keyword);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(keyword);
  }
  return out;
}

export function parseTestCaseInput(
  body: unknown,
): { ok: true; value: TestCaseInput } | { ok: false; error: TestCaseInputError } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'invalid_body' };
  }
  const raw = body as Record<string, unknown>;
  const question = typeof raw.question === 'string' ? raw.question.trim() : '';
  if (!question) return { ok: false, error: 'question_required' };
  if (question.length > TEST_QUESTION_MAX) return { ok: false, error: 'question_too_long' };
  const keywords = parseKeywords(raw.expected_keywords);
  if (keywords.length > TEST_KEYWORDS_MAX) return { ok: false, error: 'too_many_keywords' };
  if (keywords.some((k) => k.length > TEST_KEYWORD_LEN_MAX)) {
    return { ok: false, error: 'keyword_too_long' };
  }
  return {
    ok: true,
    value: { question, expected_keywords: keywords, expect_handoff: raw.expect_handoff === true },
  };
}

export interface TestEvaluation {
  passed: boolean;
  /** Expected keywords the reply did not contain. */
  missing: string[];
  /** The agent handed off when it should have answered, or vice versa. */
  handoffMismatch: boolean;
}

/**
 * A case expecting a handoff passes when the agent handed off. Otherwise
 * the agent must answer (no handoff) and the reply must contain every
 * expected keyword (case- and accent-insensitive).
 */
export function evaluateTestCase(
  result: { reply: string; handoff: boolean },
  testCase: { expected_keywords: readonly string[]; expect_handoff: boolean },
): TestEvaluation {
  if (testCase.expect_handoff) {
    return { passed: result.handoff, missing: [], handoffMismatch: !result.handoff };
  }
  const reply = normalizeText(result.reply);
  const missing = testCase.expected_keywords.filter((k) => !reply.includes(normalizeText(k)));
  const handoffMismatch = result.handoff;
  return { passed: !handoffMismatch && missing.length === 0, missing, handoffMismatch };
}
