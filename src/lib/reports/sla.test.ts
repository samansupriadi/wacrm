import { describe, expect, it } from 'vitest';
import { effectivePresence, slaRate, splitMinutes } from './sla';

const NOW = Date.parse('2026-12-09T10:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe('splitMinutes', () => {
  it('splits into days/hours/minutes/seconds', () => {
    expect(splitMinutes(0.5)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 30 });
    expect(splitMinutes(1505.25)).toEqual({ days: 1, hours: 1, minutes: 5, seconds: 15 });
  });

  it('returns null for missing or invalid values', () => {
    expect(splitMinutes(null)).toBeNull();
    expect(splitMinutes(-1)).toBeNull();
    expect(splitMinutes(Number.NaN)).toBeNull();
  });
});

describe('slaRate', () => {
  it('ignores pending sessions', () => {
    expect(slaRate(3, 1)).toBe(75);
    expect(slaRate(0, 0)).toBeNull();
  });
});

describe('effectivePresence', () => {
  it('downgrades stale presence', () => {
    expect(effectivePresence('online', ago(2), NOW)).toBe('online');
    expect(effectivePresence('online', ago(10), NOW)).toBe('away');
    expect(effectivePresence('away', ago(1), NOW)).toBe('away');
    expect(effectivePresence('online', ago(45), NOW)).toBe('offline');
    expect(effectivePresence(null, null, NOW)).toBe('offline');
  });
});
