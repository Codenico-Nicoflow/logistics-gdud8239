import PDFDocument from 'pdfkit';
import type { AttendanceStatus } from '@prisma/client';
import type { Week } from './attendance.service';
import { drawText, registerHebrewFonts, type DrawOpts } from '../common/pdf-text';

const STATUS_HE: Record<AttendanceStatus, { m: string; f: string }> = {
  PRESENT: { m: 'נוכח', f: 'נוכחת' },
  LEAVING: { m: 'יציאה', f: 'יציאה' },
  RETURNING: { m: 'חזרה', f: 'חזרה' },
  ON_LEAVE: { m: 'חופש', f: 'חופש' },
  GIMELIM: { m: 'גימלים', f: 'גימלים' },
  CLOSED_ORDER: { m: 'צו סגור', f: 'צו סגור' },
  OTHER: { m: 'אחר', f: 'אחר' },
};

const STATUS_COLOR: Record<AttendanceStatus, { bg: string; fg: string }> = {
  PRESENT: { bg: '#d9efdf', fg: '#1d5a35' },
  LEAVING: { bg: '#fbe7c4', fg: '#7a4b00' },
  RETURNING: { bg: '#d6e8f7', fg: '#1b4f7a' },
  ON_LEAVE: { bg: '#e6e6e6', fg: '#444444' },
  GIMELIM: { bg: '#e7dcf3', fg: '#52307a' },
  CLOSED_ORDER: { bg: '#f6d5d2', fg: '#8a2a22' },
  OTHER: { bg: '#eeeeee', fg: '#555555' },
};

const DAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];

function ddmm(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}.${m}`;
}

/** The week's grid as an A4-landscape PDF: member on the right, Sunday to Saturday leftwards. */
export function buildWeekPdf(week: Week, unitName: string, generatedAt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, info: { Title: 'ימי יציאה' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    registerHebrewFonts(doc);
    const draw = (text: string, opts: DrawOpts): void => drawText(doc, text, opts);

    const pageW = doc.page.width;
    const margin = 28;
    const right = pageW - margin;
    const left = margin;
    const nameW = 120;
    const dayW = (right - left - nameW) / 7;
    const rowH = 24;

    // Title bar
    doc.rect(left, margin, right - left, 40).fill('#14352b');
    draw(`ימי יציאה  ·  שבוע ${ddmm(week.dates[0] as string)} – ${ddmm(week.dates[6] as string)}`, {
      right: right - 14,
      y: margin + 10,
      size: 18,
      bold: true,
      color: '#ffffff',
    });
    draw(unitName, { right: left + 110, left: left + 14, y: margin + 14, size: 11, color: '#cfe3d8', center: false });

    // Header row
    let y = margin + 40 + 10;
    doc.rect(left, y, right - left, rowH + 6).fill('#2f6b53');
    draw('חבר צוות', { right: right - 10, y: y + 8, size: 11, bold: true, color: '#ffffff' });
    week.dates.forEach((d, i) => {
      const cellRight = right - nameW - i * dayW;
      draw(`${DAYS[i]}  ${ddmm(d)}`, {
        right: cellRight,
        left: cellRight - dayW,
        y: y + 8,
        size: 10.5,
        bold: true,
        color: '#ffffff',
        center: true,
      });
    });
    y += rowH + 6;

    // Body
    week.rows.forEach((row, index) => {
      if (y + rowH > doc.page.height - margin - rowH - 18) {
        doc.addPage();
        y = margin;
      }
      doc.rect(left, y, right - left, rowH).fill(index % 2 === 0 ? '#ffffff' : '#f4f6f4');
      draw(row.nickname, { right: right - 10, y: y + 6.5, size: 11, bold: true });
      row.cells.forEach((cell, i) => {
        if (!cell.status) return;
        const cellRight = right - nameW - i * dayW;
        const color = STATUS_COLOR[cell.status];
        doc.roundedRect(cellRight - dayW + 4, y + 3, dayW - 8, rowH - 6, 4).fill(color.bg);
        draw(STATUS_HE[cell.status][row.gender === 'F' ? 'f' : 'm'], {
          right: cellRight,
          left: cellRight - dayW,
          y: y + 6.5,
          size: 10.5,
          bold: true,
          color: color.fg,
          center: true,
        });
      });
      doc.moveTo(left, y + rowH).lineTo(right, y + rowH).lineWidth(0.4).strokeColor('#d8ddd8').stroke();
      y += rowH;
    });

    // Present row
    doc.rect(left, y + 2, right - left, rowH + 2).fill('#e8efe9');
    draw('נוכחים', { right: right - 10, y: y + 9, size: 11, bold: true, color: '#1d5a35' });
    week.presentPerDay.forEach((count, i) => {
      const returning = week.returningPerDay[i] ?? 0;
      const cellRight = right - nameW - i * dayW;
      draw(returning > 0 ? `${count} (+${returning})` : String(count), {
        right: cellRight,
        left: cellRight - dayW,
        y: y + 9,
        size: 11,
        bold: true,
        color: '#1d5a35',
        center: true,
      });
    });
    y += rowH + 8;

    draw(`הופק ${generatedAt}`, { right: right, y: doc.page.height - margin - 10, size: 8.5, color: '#777777' });
    doc.end();
  });
}
