import { describe, expect, it } from 'vitest';
import {
  csatReplyId,
  isIdle,
  parseCsatReply,
  parseIdleMinutes,
  serviceWindowOpen,
  summarizeScores,
} from './csat';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const SURVEY = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('CSAT reply ids', () => {
  it('round-trips a survey id and score', () => {
    expect(parseCsatReply(csatReplyId(SURVEY, 4))).toEqual({ surveyId: SURVEY, score: 4 });
  });

  it('rejects other interactive replies and bad scores', () => {
    expect(parseCsatReply('menu:pricing')).toBeNull();
    expect(parseCsatReply(`csat:${SURVEY}:6`)).toBeNull();
    expect(parseCsatReply(`csat:not-a-uuid:3`)).toBeNull();
    expect(parseCsatReply(null)).toBeNull();
  });
});

describe('isIdle', () => {
  it('is idle when we replied last and the customer went quiet', () => {
    expect(isIdle({ status: 'open', last_reply_at: ago(90), last_inbound_at: ago(120) }, 60, NOW)).toBe(true);
  });

  it('is not idle when the customer spoke last or the threshold is not reached', () => {
    expect(isIdle({ status: 'open', last_reply_at: ago(120), last_inbound_at: ago(90) }, 60, NOW)).toBe(false);
    expect(isIdle({ status: 'open', last_reply_at: ago(30), last_inbound_at: ago(40) }, 60, NOW)).toBe(false);
    expect(isIdle({ status: 'closed', last_reply_at: ago(900), last_inbound_at: null }, 60, NOW)).toBe(false);
    expect(isIdle({ status: 'open', last_reply_at: null, last_inbound_at: ago(900) }, 60, NOW)).toBe(false);
  });
});

describe('serviceWindowOpen', () => {
  it('stays shut in the last 10 minutes of the 24 h window', () => {
    expect(serviceWindowOpen(ago(60), NOW)).toBe(true);
    expect(serviceWindowOpen(ago(24 * 60 - 5), NOW)).toBe(false);
    expect(serviceWindowOpen(null, NOW)).toBe(false);
  });
});

describe('parseIdleMinutes / summarizeScores', () => {
  it('bounds the idle threshold', () => {
    expect(parseIdleMinutes('1440')).toBe(1440);
    expect(parseIdleMinutes('10')).toBeNull();
    expect(parseIdleMinutes('20000')).toBeNull();
    expect(parseIdleMinutes('1.5')).toBeNull();
  });

  it('averages and counts satisfied (4–5) responses', () => {
    const d = summarizeScores([5, 4, 3, null, 1, 5]);
    expect(d.responses).toBe(5);
    expect(d.average).toBe(3.6);
    expect(d.satisfied).toBe(60);
    expect(d.counts).toEqual({ 1: 1, 2: 0, 3: 1, 4: 1, 5: 2 });
    expect(summarizeScores([]).average).toBeNull();
  });
});
