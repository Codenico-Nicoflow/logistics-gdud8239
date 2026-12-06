import PDFDocument from 'pdfkit';
import { drawText, registerHebrewFonts, type DrawOpts } from '../common/pdf-text';
import type { MesakemRow } from './mesakem.service';

export type MesakemPdfInput = {
  rows: MesakemRow[];
  dateLabel: string;
  unitName: string;
  generatedAt: string;
  correction: boolean;
};

const INK = '#14181c';
const GREEN = '#1d5a35';
const RED = '#8a2a22';

/**
 * The day's מסכם as an A4 portrait PDF: the item on the right, the figures running leftwards. Portrait and large type,
 * because it is read on a phone from Slack. The Hebrew font travels inside the file (see `common/pdf-text.ts`).
 */
export function buildMesakemPdf(input: MesakemPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 28, info: { Title: 'מסכם יומי' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    registerHebrewFonts(doc);
    const draw = (text: string, opts: DrawOpts): void => drawText(doc, text, opts);

    const margin = 28;
    const left = margin;
    const right = doc.page.width - margin;
    const width = right - left;
    // Right to left: item, מצבה, מנופק, בנשקייה, פער.
    const COLS = { item: 0.38, onHand: 0.14, issued: 0.14, armory: 0.14, gap: 0.2 } as const;
    const edge = (upTo: keyof typeof COLS): number => {
      let x = right;
      for (const k of Object.keys(COLS) as (keyof typeof COLS)[]) {
        x -= COLS[k] * width;
        if (k === upTo) return x;
      }
      return x;
    };
    const colRight = (k: keyof typeof COLS): number => edge(k) + COLS[k] * width;

    const filled = input.rows.filter((r) => r.nashkiyaQty !== null);
    const withGap = filled.filter((r) => r.gap !== 0);

    doc.rect(left, margin, width, 58).fill('#14352b');
    draw(`מסכם יומי${input.correction ? ' (מתוקן)' : ''}`, { right: right - 14, y: margin + 9, size: 20, bold: true, color: '#ffffff' });
    draw(input.dateLabel, { right: right - 14, y: margin + 36, size: 11.5, color: '#cfe3d8' });
    draw(input.unitName, { right: left + 150, left: left + 14, y: margin + 22, size: 11.5, color: '#cfe3d8' });

    let y = margin + 58 + 10;
    const kpis: { label: string; value: number; color: string }[] = [
      { label: 'בפער', value: withGap.length, color: withGap.length ? RED : GREEN },
      { label: 'תקינים', value: filled.length - withGap.length, color: GREEN },
      { label: 'מולאו', value: filled.length, color: '#1b4f7a' },
      { label: 'פריטים', value: input.rows.length, color: INK },
    ];
    const kw = width / kpis.length;
    kpis.forEach((k, i) => {
      const kr = right - i * kw;
      doc.roundedRect(kr - kw + 3, y, kw - 6, 40, 6).fill('#f2f5f3');
      draw(String(k.value), { right: kr - 3, left: kr - kw + 3, y: y + 5, size: 17, bold: true, color: k.color, center: true });
      draw(k.label, { right: kr - 3, left: kr - kw + 3, y: y + 26, size: 9.5, color: '#555555', center: true });
    });
    y += 40 + 12;

    const rowH = 26;
    const header = (): void => {
      doc.rect(left, y, width, rowH).fill('#2f6b53');
      const h = (t: string, k: keyof typeof COLS, c: boolean): void =>
        draw(t, { right: c ? colRight(k) : colRight(k) - 8, left: edge(k), y: y + 7, size: 10.5, bold: true, color: '#ffffff', center: c });
      h('צל"מ', 'item', false);
      h('מצבה', 'onHand', true);
      h('מנופק', 'issued', true);
      h('בנשקייה', 'armory', true);
      h('פער', 'gap', true);
      y += rowH;
    };
    header();

    input.rows.forEach((r, i) => {
      if (y + rowH > doc.page.height - margin - 30) {
        doc.addPage();
        y = margin;
        header();
      }
      doc.rect(left, y, width, rowH).fill(i % 2 === 0 ? '#ffffff' : '#f4f6f4');
      draw(r.itemName, { right: colRight('item') - 8, y: y + 7, size: 11, bold: true });
      const num = (v: number | null, k: keyof typeof COLS): void =>
        draw(v === null ? '—' : String(v), { right: colRight(k), left: edge(k), y: y + 7, size: 11, center: true });
      num(r.onHandQty, 'onHand');
      num(r.issued, 'issued');
      num(r.nashkiyaQty, 'armory');
      const gapText = r.gap === null ? '—' : r.gap === 0 ? '✓ תקין' : r.gap > 0 ? `חסר ${r.gap}` : `עודף ${-r.gap}`;
      // The ✓ glyph is not in the Hebrew subsets, so the word alone carries the meaning.
      const plain = gapText.replace('✓ ', '');
      if (r.gap !== null) {
        const bad = r.gap !== 0;
        doc.roundedRect(edge('gap') + 6, y + 4, COLS.gap * width - 12, rowH - 8, 5).fill(bad ? '#f6d5d2' : '#d9efdf');
        draw(plain, { right: colRight('gap'), left: edge('gap'), y: y + 7, size: 10.5, bold: true, color: bad ? RED : GREEN, center: true });
      } else {
        draw(plain, { right: colRight('gap'), left: edge('gap'), y: y + 7, size: 11, color: '#777777', center: true });
      }
      doc.moveTo(left, y + rowH).lineTo(right, y + rowH).lineWidth(0.4).strokeColor('#d8ddd8').stroke();
      y += rowH;
    });

    draw(`הופק ${input.generatedAt}`, { right, y: doc.page.height - margin - 10, size: 8.5, color: '#777777' });
    doc.end();
  });
}
