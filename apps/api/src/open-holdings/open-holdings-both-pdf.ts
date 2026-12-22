import PDFDocument from 'pdfkit';
import { drawText, registerHebrewFonts } from '../common/pdf-text';
import { WORLD_LABEL, combineSoldiers, stampOf, type CombinedSoldier } from './open-holdings-labels';
import type { CombinedOpenHoldings, OpenHoldingLine, OpenHoldingSoldier, OpenHoldingsWorld } from './open-holdings.types';

const GREEN = '#2f6b53';
const BRASS = '#8a6a1d';
const OXIDE = '#b5452e';
const MARGIN = 28;
const ROW = 15;
const BAND = 15;

/** The right-hand cell of a line: a serial reads as itself, anything else as a quantity. */
function amountOf(l: OpenHoldingLine): string {
  if (l.serial) return l.outstanding === 0 && l.stored > 0 ? 'באפסון' : '';
  if (l.stored === 0) return `×${l.outstanding}`;
  return l.outstanding === 0 ? `×${l.stored} באפסון` : `×${l.outstanding} (באפסון ${l.stored})`;
}

/**
 * One file per company with both worlds, soldier first: each soldier is one block with a band per world under his
 * name (green for נשקיה, brass for אפסנאות, each titled in words so a black-and-white print still tells them apart).
 * A world where he holds nothing says so, so the רס"פ can tell "checked, empty" from "forgotten". A block is never
 * split across pages. Released soldiers close the section. Both worlds are read separately and only meet here.
 */
export function buildBothWorldsPdf(both: CombinedOpenHoldings, unitName: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const report = both.armory;
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, info: { Title: 'להחזרה · נשקיה ואפסנאות' }, bufferPages: true });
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

    const bandHeight = (mine: OpenHoldingSoldier | null): number => (mine ? mine.lines.length : 1) * ROW + BAND;
    const worldBand = (world: OpenHoldingsWorld, mine: OpenHoldingSoldier | null): void => {
      const color = world === 'armory' ? GREEN : BRASS;
      doc.rect(left + 6, y, width - 6, BAND).fill(color);
      drawText(doc, WORLD_LABEL[world], { right: right - 8, y: y + 2.5, size: 9.5, bold: true, color: '#ffffff' });
      y += BAND;
      if (!mine) {
        drawText(doc, `אין ציוד ב${WORLD_LABEL[world]}`, { right: right - 18, y: y + 2.5, size: 9.5, color: '#777777' });
        y += ROW;
        return;
      }
      for (const l of mine.lines) {
        drawText(doc, l.item, { right: right - 18, left: left + SERIAL_W + 8, y: y + 2.5, size: 10 });
        const cell = l.serial ?? amountOf(l);
        if (cell) drawText(doc, cell, { right: left + SERIAL_W, left, y: y + 2.5, size: 9.5, bold: !l.serial, center: true, color: l.outstanding === 0 ? BRASS : undefined });
        if (l.serial && amountOf(l)) drawText(doc, amountOf(l), { right: left + SERIAL_W - 70, left, y: y + 2.5, size: 8.5, color: BRASS });
        doc.moveTo(left + 6, y + ROW).lineTo(right, y + ROW).lineWidth(0.3).strokeColor('#d8ddd8').stroke();
        y += ROW;
      }
    };

    const soldierBlock = (s: CombinedSoldier): void => {
      ensure(17 + bandHeight(s.armory) + bandHeight(s.quartermaster) + 6);
      doc.rect(left, y, width, 17).fill('#eef2ef');
      drawText(doc, s.name, { right: right - 8, y: y + 3.5, size: 10.5, bold: true });
      if (s.personalNumber) drawText(doc, s.personalNumber, { right: left + 90, left: left + 8, y: y + 3.5, size: 9, color: '#555555' });
      y += 17;
      worldBand('armory', s.armory);
      worldBand('quartermaster', s.quartermaster);
      y += 6;
    };

    const soldiers = combineSoldiers(both);
    const used = new Set(soldiers.map((s) => s.company));
    const companies = report.companies.filter((c) => (report.company ? c.code === report.company : used.has(c.code)));
    companies.forEach((c, idx) => {
      if (idx > 0) {
        doc.addPage();
        y = MARGIN;
      }
      const mine = soldiers.filter((s) => s.company === c.code);
      const out = mine.reduce((n, s) => n + (s.armory?.outstanding ?? 0) + (s.quartermaster?.outstanding ?? 0), 0);
      const stored = mine.reduce((n, s) => n + (s.armory?.stored ?? 0) + (s.quartermaster?.stored ?? 0), 0);

      doc.rect(left, y, width, 48).fill('#14352b');
      drawText(doc, `להחזרה · נשקיה ואפסנאות · פלוגה ${c.name}`, { right: right - 14, y: y + 8, size: 17, bold: true, color: '#ffffff' });
      drawText(doc, `${out} חתום${stored ? ` · ${stored} באפסון` : ''} · ${mine.length} ${report.onlySelected ? 'חיילים שנבחרו' : 'חיילים'}`, { right: right - 14, y: y + 30, size: 10.5, color: '#cfe3d8' });
      drawText(doc, unitName, { right: left + 170, left: left + 14, y: y + 18, size: 11, color: '#cfe3d8' });
      y += 48 + 8;

      const gone = mine.filter((s) => !s.isActive);
      mine.filter((s) => s.isActive).forEach(soldierBlock);
      if (gone.length > 0) {
        y += 6;
        ensure(24 + 60);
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
