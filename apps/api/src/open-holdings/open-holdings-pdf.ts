import PDFDocument from 'pdfkit';
import { drawText, registerHebrewFonts } from '../common/pdf-text';
import { WORLD_LABEL, companiesWithHoldings, stampOf } from './open-holdings-labels';
import type { OpenHoldingLine, OpenHoldingSoldier, OpenHoldingsReport } from './open-holdings.types';

const GREEN = '#2f6b53';
const OXIDE = '#b5452e';
const MARGIN = 28;

/** What a line says on the right-hand cell: a serial reads as itself, anything else as a quantity. */
function amountOf(l: OpenHoldingLine): string {
  if (l.serial) return l.outstanding === 0 && l.stored > 0 ? 'באפסון' : '';
  if (l.stored === 0) return `×${l.outstanding}`;
  return l.outstanding === 0 ? `×${l.stored} באפסון` : `×${l.outstanding} (באפסון ${l.stored})`;
}

/**
 * The page the רס"פ chases people with: per company, each soldier and what he is still signed for (item and מסד, no
 * dates). A company starts on its own page, so asking for one company gives that company's file and "all" gives one
 * file with a section per company. Released soldiers close their company's section, set apart.
 */
export function buildOpenHoldingsPdf(report: OpenHoldingsReport, unitName: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const world = WORLD_LABEL[report.world];
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, info: { Title: `חתום פתוח ${world}` }, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    registerHebrewFonts(doc);

    const left = MARGIN;
    const right = doc.page.width - MARGIN;
    const width = right - left;
    const bottom = doc.page.height - MARGIN - 16;
    const SERIAL_W = 140;
    let y = MARGIN;
    const ensure = (need: number): void => {
      if (y + need > bottom) {
        doc.addPage();
        y = MARGIN;
      }
    };

    const soldierBlock = (s: OpenHoldingSoldier): void => {
      ensure(17 + 15);
      doc.rect(left, y, width, 17).fill('#eef2ef');
      drawText(doc, s.name, { right: right - 8, y: y + 3.5, size: 10.5, bold: true });
      if (s.personalNumber) drawText(doc, s.personalNumber, { right: left + 90, left: left + 8, y: y + 3.5, size: 9, color: '#555555' });
      y += 17;
      for (const l of s.lines) {
        ensure(15);
        drawText(doc, l.item, { right: right - 18, left: left + SERIAL_W + 8, y: y + 2.5, size: 10 });
        const cell = l.serial ?? amountOf(l);
        if (cell) drawText(doc, cell, { right: left + SERIAL_W, left, y: y + 2.5, size: 9.5, bold: !l.serial, center: true, color: l.outstanding === 0 ? '#8a6a1d' : undefined });
        if (l.serial && amountOf(l)) drawText(doc, amountOf(l), { right: left + SERIAL_W - 70, left, y: y + 2.5, size: 8.5, color: '#8a6a1d' });
        doc.moveTo(left, y + 15).lineTo(right, y + 15).lineWidth(0.3).strokeColor('#d8ddd8').stroke();
        y += 15;
      }
    };

    const companies = companiesWithHoldings(report);
    companies.forEach((c, idx) => {
      if (idx > 0) {
        doc.addPage();
        y = MARGIN;
      }
      const mine = report.soldiers.filter((s) => s.company === c.code);
      const active = mine.filter((s) => s.isActive);
      const gone = mine.filter((s) => !s.isActive);
      const out = mine.reduce((n, s) => n + s.outstanding, 0);
      const stored = mine.reduce((n, s) => n + s.stored, 0);

      doc.rect(left, y, width, 48).fill('#14352b');
      drawText(doc, `חתום פתוח ${world} · פלוגה ${c.name}`, { right: right - 14, y: y + 8, size: 17, bold: true, color: '#ffffff' });
      drawText(doc, `${out} חתום${stored ? ` · ${stored} באפסון` : ''} · ${mine.length} חיילים`, { right: right - 14, y: y + 30, size: 10.5, color: '#cfe3d8' });
      drawText(doc, unitName, { right: left + 170, left: left + 14, y: y + 18, size: 11, color: '#cfe3d8' });
      y += 48 + 8;

      if (mine.length === 0) {
        drawText(doc, 'אין ציוד חתום', { right: right - 8, y, size: 11, color: '#555555' });
        return;
      }
      active.forEach(soldierBlock);
      if (gone.length > 0) {
        y += 6;
        ensure(24 + 32);
        doc.rect(left, y, width, 22).fill(OXIDE);
        drawText(doc, `משוחררים שעדיין חתומים · ${gone.length}`, { right: right - 8, y: y + 5, size: 11, bold: true, color: '#ffffff' });
        y += 22;
        gone.forEach(soldierBlock);
      }
    });
    if (companies.length === 0) drawText(doc, 'אין ציוד חתום', { right, y: MARGIN, size: 12, color: '#555555' });

    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      drawText(doc, `הופק ${stampOf(report.generatedAt)} · עמוד ${i + 1} מתוך ${pages.count}`, { right, y: doc.page.height - MARGIN - 10, size: 8.5, color: '#777777' });
    }
    doc.end();
  });
}
