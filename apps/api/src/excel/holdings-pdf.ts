import PDFDocument from 'pdfkit';
import { drawText, registerHebrewFonts } from '../common/pdf-text';

export type HoldingsPdfInput = {
  unitName: string;
  dateLabel: string;
  generatedAt: string;
  kpis: { label: string; value: number }[];
  companies: {
    name: string;
    soldiers: { name: string; personalNumber: string; lines: { item: string; serial: string; quantity: number; stored: number }[] }[];
  }[];
};

const GREEN = '#2f6b53';

/**
 * Everything signed for right now, by company and soldier, as an A4 portrait PDF with the Hebrew font inside the
 * file. It is the readable twin of the nightly workbook's סקירה and חתימות sheets: Slack's iPhone preview of an
 * Excel draws Hebrew as empty boxes, a PDF it shows properly.
 */
export function buildHoldingsPdf(input: HoldingsPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 28, info: { Title: 'דוח צל"מ יומי' }, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    registerHebrewFonts(doc);

    const margin = 28;
    const left = margin;
    const right = doc.page.width - margin;
    const width = right - left;
    const bottom = doc.page.height - margin - 14;
    // Right to left: soldier / item, מסד, כמות.
    const QTY_W = 92;
    const SERIAL_W = 90;

    doc.rect(left, margin, width, 52).fill('#14352b');
    drawText(doc, 'דוח צל"מ יומי', { right: right - 14, y: margin + 8, size: 19, bold: true, color: '#ffffff' });
    drawText(doc, input.dateLabel, { right: right - 14, y: margin + 31, size: 11, color: '#cfe3d8' });
    drawText(doc, input.unitName, { right: left + 150, left: left + 14, y: margin + 20, size: 11, color: '#cfe3d8' });

    let y = margin + 52 + 10;
    const kw = width / Math.max(input.kpis.length, 1);
    input.kpis.forEach((k, i) => {
      const kr = right - i * kw;
      doc.roundedRect(kr - kw + 3, y, kw - 6, 38, 6).fill('#f2f5f3');
      drawText(doc, String(k.value), { right: kr - 3, left: kr - kw + 3, y: y + 4, size: 16, bold: true, color: GREEN, center: true });
      drawText(doc, k.label, { right: kr - 3, left: kr - kw + 3, y: y + 24, size: 9, color: '#555555', center: true });
    });
    y += 38 + 10;

    const ensure = (need: number): void => {
      if (y + need > bottom) {
        doc.addPage();
        y = margin;
      }
    };

    for (const company of input.companies) {
      const people = company.soldiers.length;
      const units = company.soldiers.reduce((n, s) => n + s.lines.reduce((m, l) => m + l.quantity, 0), 0);
      ensure(24 + 20);
      doc.rect(left, y, width, 22).fill(GREEN);
      drawText(doc, `פלוגה ${company.name}   ·   ${people} חיילים   ·   ${units} יחידות`, { right: right - 8, y: y + 5, size: 11, bold: true, color: '#ffffff' });
      y += 22;

      for (const s of company.soldiers) {
        ensure(18 + 16);
        doc.rect(left, y, width, 17).fill('#eef2ef');
        drawText(doc, s.name, { right: right - 8, y: y + 3.5, size: 10.5, bold: true });
        if (s.personalNumber) drawText(doc, s.personalNumber, { right: left + 90, left: left + 8, y: y + 3.5, size: 9, color: '#555555', center: false });
        y += 17;
        for (const l of s.lines) {
          ensure(15);
          drawText(doc, l.item, { right: right - 18, left: left + QTY_W + SERIAL_W + 8, y: y + 2.5, size: 10 });
          if (l.serial) drawText(doc, l.serial, { right: left + QTY_W + SERIAL_W, left: left + QTY_W, y: y + 2.5, size: 9.5, center: true });
          const qty = l.stored > 0 ? `${l.quantity} (מאופסן ${l.stored})` : String(l.quantity);
          drawText(doc, qty, { right: left + QTY_W, left, y: y + 2.5, size: 10, bold: true, center: true });
          doc.moveTo(left, y + 15).lineTo(right, y + 15).lineWidth(0.3).strokeColor('#d8ddd8').stroke();
          y += 15;
        }
      }
      y += 6;
    }

    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      drawText(doc, `הופק ${input.generatedAt} · עמוד ${i + 1} מתוך ${pages.count}`, { right, y: doc.page.height - margin - 10, size: 8.5, color: '#777777' });
    }
    doc.end();
  });
}
