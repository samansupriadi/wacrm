// ============================================================
// Tiny dependency-free PDF writer — enough for a one-page invoice.
//
// Supports: A4 pages, the two standard Helvetica fonts (no embedding,
// WinAnsi encoding), text (left / right aligned), lines and filled
// rectangles. Text outside Latin-1 is transliterated (— → -, etc.) or
// replaced with "?", because standard fonts carry no other glyphs.
// ============================================================

export const A4 = { width: 595.28, height: 841.89 } as const;

export type FontName = 'regular' | 'bold';
export type Rgb = [number, number, number];

// Helvetica advance widths (1/1000 em) for ASCII 32..126, from the AFM.
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
  584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
  278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222,
  500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
  500, 334, 260, 334, 584,
];
// Helvetica-Bold is ~4% wider on average; good enough for alignment.
const BOLD_FACTOR = 1.04;

const TRANSLIT: Record<string, string> = {
  '\u2014': '-',
  '\u2013': '-',
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2026': '...',
  '\u2192': '->',
  '\u00A0': ' ',
  '\u202F': ' ',
  '\u2022': '-',
  '\u221E': 'unlimited',
};

/** Make `s` representable in WinAnsi/Latin-1. */
export function toLatin1(s: string): string {
  let out = '';
  for (const ch of s) {
    if (TRANSLIT[ch] !== undefined) out += TRANSLIT[ch];
    else if (ch.charCodeAt(0) <= 0xff) out += ch;
    else out += '?';
  }
  return out;
}

export function textWidth(
  s: string,
  size: number,
  font: FontName = 'regular'
): number {
  let w = 0;
  for (const ch of toLatin1(s)) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? HELVETICA_WIDTHS[c - 32] : 556;
  }
  return (w / 1000) * size * (font === 'bold' ? BOLD_FACTOR : 1);
}

function escapePdfString(s: string): string {
  return toLatin1(s)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[\r\n]/g, ' ');
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();

export class PdfPage {
  private ops: string[] = [];

  text(
    s: string,
    x: number,
    y: number,
    opts: {
      size?: number;
      font?: FontName;
      color?: Rgb;
      align?: 'left' | 'right';
    } = {}
  ): this {
    const size = opts.size ?? 10;
    const font = opts.font ?? 'regular';
    const [r, g, b] = opts.color ?? [0.1, 0.1, 0.15];
    const tx = opts.align === 'right' ? x - textWidth(s, size, font) : x;
    this.ops.push(
      `${n(r)} ${n(g)} ${n(b)} rg BT /${font === 'bold' ? 'F2' : 'F1'} ${n(size)} Tf ${n(tx)} ${n(y)} Td (${escapePdfString(s)}) Tj ET`
    );
    return this;
  }

  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    opts: { width?: number; color?: Rgb } = {}
  ): this {
    const [r, g, b] = opts.color ?? [0.85, 0.87, 0.9];
    this.ops.push(
      `${n(r)} ${n(g)} ${n(b)} RG ${n(opts.width ?? 0.8)} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`
    );
    return this;
  }

  rect(x: number, y: number, w: number, h: number, color: Rgb): this {
    const [r, g, b] = color;
    this.ops.push(
      `${n(r)} ${n(g)} ${n(b)} rg ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`
    );
    return this;
  }

  content(): string {
    return this.ops.join('\n');
  }
}

/** Serialise pages into a complete PDF file. */
export function buildPdf(
  pages: PdfPage[],
  info: { title?: string } = {}
): Buffer {
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length; // object number
  };

  const catalogId = add(''); // placeholder, filled below
  const pagesId = add('');
  const f1 = add(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  );
  const f2 = add(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  );
  const pageIds: number[] = [];
  for (const page of pages) {
    const stream = page.content();
    const contentId = add(
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`
    );
    pageIds.push(
      add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] ` +
          `/Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${contentId} 0 R >>`
      )
    );
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const infoId = add(
    `<< /Title (${escapePdfString(info.title ?? '')}) /Producer (wacrm) >>`
  );

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets)
    out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
