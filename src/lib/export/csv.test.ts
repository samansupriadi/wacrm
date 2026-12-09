import { describe, expect, it } from 'vitest';
import { csvField, datedFilename, toCsv } from './csv';

describe('csvField', () => {
  it('quotes and escapes', () => {
    expect(csvField('a "b", c')).toBe('"a ""b"", c"');
    expect(csvField(null)).toBe('""');
    expect(csvField(12.5)).toBe('"12.5"');
  });

  it('neutralises spreadsheet formulas but keeps negative numbers', () => {
    expect(csvField('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvField('+62 812-345')).toBe('"+62 812-345"');
    expect(csvField('+cmd|calc')).toBe('"\'+cmd|calc"');
    expect(csvField('@sum')).toBe('"\'@sum"');
    expect(csvField('-12.5')).toBe('"-12.5"');
    expect(csvField(-3)).toBe('"-3"');
  });
});

describe('toCsv', () => {
  it('joins header and rows with CRLF', () => {
    expect(toCsv(['a', 'b'], [[1, 'x'], [2, undefined]])).toBe('"a","b"\r\n"1","x"\r\n"2",""');
  });
});

describe('datedFilename', () => {
  it('appends the local date', () => {
    expect(datedFilename('report', new Date(2026, 0, 5))).toBe('report-2026-01-05.csv');
  });
});
