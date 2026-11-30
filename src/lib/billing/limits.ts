// ============================================================
// Plan-limit errors — shared by client components and API routes.
//
// The limit triggers in migration 061 raise `plan_limit:<kind>` with
// the limit in the HINT. PostgREST forwards that as
// `{ message: 'plan_limit:contacts', hint: '500', code: 'P0001' }`.
// `planLimitFromError` recognises it so a caller can show a translated
// "upgrade your plan" message instead of a raw database error.
// ============================================================

import type { LimitKind } from './plans';

export interface PlanLimitHit {
  kind: LimitKind;
  limit: number | null;
}

const KINDS: readonly LimitKind[] = ['members', 'contacts', 'broadcasts'];

export function planLimitFromError(err: unknown): PlanLimitHit | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as {
    message?: unknown;
    hint?: unknown;
    error?: unknown;
    code?: unknown;
  };
  const raw =
    typeof e.message === 'string'
      ? e.message
      : typeof e.error === 'string'
        ? e.error
        : '';
  const m = /plan_limit:([a-z]+)/.exec(raw);
  if (!m || !(KINDS as readonly string[]).includes(m[1])) return null;
  const hint = typeof e.hint === 'string' ? Number.parseInt(e.hint, 10) : NaN;
  return {
    kind: m[1] as LimitKind,
    limit: Number.isFinite(hint) ? hint : null,
  };
}

/** The JSON body API routes return (HTTP 402) when a plan limit blocks them. */
export interface PlanLimitResponseBody {
  error: string;
  code: 'plan_limit';
  kind: LimitKind | 'ai' | 'api' | 'suspended';
}
