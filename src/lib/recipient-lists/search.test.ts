import { describe, expect, it } from 'vitest';
import { searchPattern } from './search';

describe('searchPattern', () => {
  it('wraps the trimmed text in wildcards', () => {
    expect(searchPattern('  budi ')).toBe('*budi*');
    expect(searchPattern('+62 812')).toBe('*+62 812*');
  });

  it('strips characters that would break a PostgREST or() filter', () => {
    expect(searchPattern(String.raw`a,b(c)*d%e"f\g:h`)).toBe('*a b c d e f g h*');
  });

  it('returns null for empty input', () => {
    expect(searchPattern('   ')).toBeNull();
    expect(searchPattern(',,()')).toBeNull();
  });
});
