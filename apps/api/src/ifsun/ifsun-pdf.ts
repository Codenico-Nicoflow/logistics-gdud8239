import PDFDocument from 'pdfkit';
import type { IfsunRecord } from '@prisma/client';
import type { Unit } from '../battalion/battalion.service';
import { box, drawField, drawFitted, drawFooter, drawSignatureSlot, GREY, LEFT, MARGIN, RIGHT, WIDTH } from '../common/pdf-sheet';
import { drawText, registerHebrewFonts, wrapText } from '../common/pdf-text';
import { STATUS_HE, when } from './ifsun.html';

const GAP = 10;
const PARTY_H = 190;

/** The אפסון document as a real PDF, for a phone that cannot print a web page: same content as the HTML page. */
export function buildIfsunPdf(r: IfsunRecord, unit: Unit): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `אפסון — ${r.soldierNameSnapshot}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    registerHebrewFonts(doc);

    drawText(doc, 'אפסון ציוד בנשקייה', { right: RIGHT, left: LEFT, y: MARGIN, size: 18, bold: true, center: true });
    drawText(doc, `${unit.name} · הופק ${when(new Date())}`, { right: RIGHT, left: LEFT, y: MARGIN + 26, size: 9, center: true });

    const rows: [string, string][] = [
      ['חייל', r.soldierNameSnapshot],
      ['פריט', `${r.itemNameSnapshot}${r.quantity > 1 ? ` ×${r.quantity}` : ''}`],
      ['מסד', r.serialSnapshot ?? ''],
      ['סטטוס', STATUS_HE[r.status]],
    ];
    const rowH = 24;
    const labelW = WIDTH * 0.28;
    let y = MARGIN + 50;
    for (const [label, value] of rows) {
      box(doc, LEFT, y, WIDTH, rowH);
      doc.rect(RIGHT - labelW, y, labelW, rowH).fill(GREY);
      box(doc, RIGHT - labelW, y, labelW, rowH);
      drawText(doc, label, { right: RIGHT - 8, y: y + 7, size: 10.5, bold: true });
      drawFitted(doc, value, { right: RIGHT - labelW - 8, left: LEFT + 8, y: y + 7, size: 10.5 });
      y += rowH;
    }
    y += 14;

    const half = (title: string, name: string | null, at: Date | null, image: string | null, by: string | null, i: number): void => {
      const w = (WIDTH - GAP) / 2;
      const right = RIGHT - i * (w + GAP);
      const left = right - w;
      box(doc, left, y, w, PARTY_H);
      doc.rect(left, y, w, 20).fill(GREY);
      box(doc, left, y, w, 20);
      drawText(doc, title, { right: right - 7, y: y + 5, size: 10.5, bold: true });
      drawField(doc, 'שם', name ?? '', right, left, y + 28, 62);
      drawField(doc, 'תאריך ושעה', when(at), right, left, y + 28 + 21, 62);
      drawField(doc, 'נרשם ע״י', by ?? '', right, left, y + 28 + 42, 62);
      const sy = y + 28 + 42 + 28;
      drawSignatureSlot(doc, image, left + 7, sy, w - 14, y + PARTY_H - 7 - sy, 'אין חתימה שמורה');
    };
    half('הפקדה', r.storeSignerName, r.storedAt, r.storeSignatureImage, r.storedByName, 0);
    if (r.status !== 'STORED') {
      half(r.status === 'CREDITED' ? 'זיכוי' : 'לקיחה', r.collectSignerName, r.closedAt, r.collectSignatureImage, r.closedByName, 1);
    }
    y += PARTY_H + 14;

    const notes = [r.notes, r.closeNotes].filter(Boolean).join(' · ');
    if (notes) {
      wrapText(doc, `הערות: ${notes}`, WIDTH, 10).forEach((line, i) => drawText(doc, line, { right: RIGHT, y: y + i * 14, size: 10 }));
    }

    drawFooter(doc, unit.name, when(new Date()));
    doc.end();
  });
}
