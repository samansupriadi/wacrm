/**
 * Builds an `ilike` pattern for a PostgREST `.or()` filter from free
 * text. Characters that carry meaning in the filter syntax (commas,
 * parentheses, wildcards, quotes, backslashes) are dropped so a search
 * can't break out of its condition. Returns null for an empty query.
 */
export function searchPattern(raw: string): string | null {
  const cleaned = raw.replace(/[,()*%"\\:]/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned ? `*${cleaned}*` : null;
}
