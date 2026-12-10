/**
 * CSV building + download shared by the reports and the export center.
 *
 * Every field is quoted (RFC 4180). Values that a spreadsheet would run
 * as a formula (`=`, `+`, `-`, `@`, tab, CR at the start) get a leading
 * apostrophe so an exported contact name like `=HYPERLINK(...)` stays text
 * (CSV/formula injection). Values made only of digits, spaces and
 * `+-()` (negative numbers, phone numbers) cannot call a function and are
 * left alone.
 */
export type CsvValue = string | number | boolean | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;
const NUMERIC_ONLY = /^[+\-]?[\d\s().+-]+$/;

export function csvField(value: CsvValue): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(text) && !NUMERIC_ONLY.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(header: readonly string[], rows: readonly (readonly CsvValue[])[]): string {
  return [header, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n');
}

/** Triggers a browser download. Prepends a BOM so Excel reads UTF-8. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** `name-2026-12-09.csv` style filename for today's local date. */
export function datedFilename(base: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${base}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}
