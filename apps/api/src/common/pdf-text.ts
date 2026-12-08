import { readFileSync } from 'node:fs';
import type PDFDocument from 'pdfkit';

/**
 * Hebrew in a PDF the phone can read. The font is embedded in the file, so a viewer that has no Hebrew font of its
 * own (a phone's preview, Slack's) draws letters instead of empty boxes.
 *
 * The Noto Sans Hebrew files ship as two subsets (Hebrew letters, Latin + digits), so a line is drawn in runs, each
 * in the face that actually has its glyphs.
 */
const FILE = (subset: 'hebrew' | 'latin', weight: 400 | 700): string =>
  require.resolve(`@fontsource/noto-sans-hebrew/files/noto-sans-hebrew-${subset}-${weight}-normal.woff`);

const HE = /[֐-׿]/;
const MIRROR: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '<': '>', '>': '<' };

type Run = { text: string; hebrew: boolean; space: boolean };

export const hasHebrew = (text: string): boolean => HE.test(text);

/**
 * Splits logical text into runs by the face that has the glyphs. PDFKit's font layout already sets a Hebrew run
 * right-to-left, so a run is handed over in logical order — it is the runs themselves that are placed right to left.
 */
function runsOf(text: string): Run[] {
  const runs: Run[] = [];
  for (const ch of text) {
    const hebrew = HE.test(ch);
    // Whitespace is a run of its own: attached to a neighbour it would end up on that neighbour's far side once
    // runs are placed right to left.
    const space = /\s/.test(ch);
    const last = runs[runs.length - 1];
    if (last && last.hebrew === hebrew && last.space === space) last.text += ch;
    else runs.push({ text: ch, hebrew, space });
  }
  // A bracket that stands alone between runs flips in right-to-left text; one inside a Latin run ("(7.62)") is drawn
  // left to right with its content and keeps its shape.
  if (HE.test(text)) {
    for (const r of runs) {
      if (!r.hebrew && !r.space && !/[\p{L}\p{N}]/u.test(r.text)) r.text = [...r.text].map((c) => MIRROR[c] ?? c).join('');
    }
  }
  return runs;
}

let cached: { he400: Buffer; he700: Buffer; la400: Buffer; la700: Buffer } | undefined;

/** The font files are read once per process; a document registers them under its own names. */
export function registerHebrewFonts(doc: InstanceType<typeof PDFDocument>): void {
  cached ??= {
    he400: readFileSync(FILE('hebrew', 400)),
    he700: readFileSync(FILE('hebrew', 700)),
    la400: readFileSync(FILE('latin', 400)),
    la700: readFileSync(FILE('latin', 700)),
  };
  doc.registerFont('he400', cached.he400);
  doc.registerFont('he700', cached.he700);
  doc.registerFont('la400', cached.la400);
  doc.registerFont('la700', cached.la700);
}

export type DrawOpts = {
  right: number;
  left?: number;
  y: number;
  size: number;
  bold?: boolean;
  color?: string;
  center?: boolean;
};

/** Draws `text` right-aligned to `right` (x of its right edge), or centred in [left,right]. */
export function drawText(doc: InstanceType<typeof PDFDocument>, text: string, opts: DrawOpts): void {
  const w = opts.bold ? 700 : 400;
  // Text with no Hebrew in it ("Dan Cohen 2", "10 (+1)") reads left to right, so its runs are laid out in
  // reverse of the right-to-left placement below.
  const logical = runsOf(text);
  const ordered = HE.test(text) ? logical : [...logical].reverse();
  const runs = ordered.map((r) => ({ ...r, font: `${r.hebrew ? 'he' : 'la'}${w}` }));
  doc.fontSize(opts.size);
  const widths = runs.map((r) => doc.font(r.font).widthOfString(r.text));
  const total = widths.reduce((a, b) => a + b, 0);
  // Logical order runs right to left: the first run sits at the right edge.
  let x = opts.center && opts.left !== undefined ? opts.left + (opts.right - opts.left + total) / 2 : opts.right;
  doc.fillColor(opts.color ?? '#14181c');
  runs.forEach((r, i) => {
    x -= widths[i] as number;
    doc.font(r.font).text(r.text, x, opts.y, { lineBreak: false });
  });
}

/** How wide `text` draws at `size`, run by run as `drawText` lays it out. */
export function widthOfText(doc: InstanceType<typeof PDFDocument>, text: string, size: number, bold = false): number {
  const w = bold ? 700 : 400;
  doc.fontSize(size);
  return runsOf(text).reduce((sum, r) => sum + doc.font(`${r.hebrew ? 'he' : 'la'}${w}`).widthOfString(r.text), 0);
}

/**
 * Breaks `text` into lines no wider than `maxWidth`, at spaces; a single word wider than a line (a long serial) is
 * broken anywhere. Lines come back in logical order, the first line first.
 */
export function wrapText(doc: InstanceType<typeof PDFDocument>, text: string, maxWidth: number, size: number, bold = false): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const width = (t: string): number => widthOfText(doc, t, size, bold);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (width(candidate) <= maxWidth) {
      cur = candidate;
      continue;
    }
    if (cur) lines.push(cur);
    cur = '';
    if (width(word) <= maxWidth) {
      cur = word;
      continue;
    }
    let piece = '';
    for (const ch of word) {
      if (piece && width(piece + ch) > maxWidth) {
        lines.push(piece);
        piece = ch;
      } else piece += ch;
    }
    cur = piece;
  }
  if (cur) lines.push(cur);
  return lines;
}
