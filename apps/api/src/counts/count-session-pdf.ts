import PDFDocument from 'pdfkit';
import type { Unit } from '../battalion/battalion.service';
import { PAGE_H, box, drawFitted, drawField, drawFooter, drawSignatureSlot, hline, GREY, LEFT, MARGIN, RIGHT, WIDTH } from '../common/pdf-sheet';
import { drawText, registerHebrewFonts } from '../common/pdf-text';
import { SHIFT_HE, formatDate, type CountSessionForPrint } from './count-session.html';

const GAP = 10;
const HEAD_H = 20;
const PARTY_H = 160;
const FOOTER_H = 20;
/** Right to left, the order of the printed sheet and the screen. */
const QTY_HEADS = ['בנשקייה', 'מנופק', 'מצבה'] as const;

/**
 * The signed count sheet as a real PDF, for the phone that cannot print a web page (an installed web app on iOS).
 * Same content as the HTML page: the items in two side-by-side columns, then the two signer boxes.
 */
export function buildCountSessionPdf(session: CountSessionForPrint, unit: Unit): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const title = `ספירת נשקייה ${unit.name} — ${SHIFT_HE[session.shift]} — ${formatDate(session.sessionDate)}`;
    const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    registerHebrewFonts(doc);

    drawText(doc, unit.number, { right: LEFT + 56, left: LEFT, y: MARGIN, size: 15, bold: true, center: true });
    drawText(doc, 'גדוד', { right: LEFT + 56, left: LEFT, y: MARGIN + 19, size: 8.5, center: true });
    drawText(doc, 'ספירת נשקייה', { right: RIGHT, left: LEFT, y: MARGIN + 6, size: 16, bold: true, center: true });
    drawText(doc, SHIFT_HE[session.shift], { right: RIGHT, y: MARGIN, size: 10 });
    drawText(doc, formatDate(session.sessionDate), { right: RIGHT, y: MARGIN + 14, size: 13, bold: true });
    const mastheadBottom = MARGIN + 38;
    hline(doc, LEFT, RIGHT, mastheadBottom, 1.6);

    // The item list grows over time: rows stay comfortable while they fit and shrink once they would not.
    const half = Math.ceil(session.rows.length / 2);
    const tableTop = mastheadBottom + 10;
    const partiesTop = PAGE_H - MARGIN - FOOTER_H - 8 - PARTY_H;
    const room = partiesTop - 10 - tableTop - HEAD_H;
    const rowH = Math.min(21, Math.max(9, room / Math.max(half, 1)));
    const size = rowH >= 17 ? 10.5 : rowH >= 13 ? 9 : 7.5;
    const colW = (WIDTH - GAP) / 2;
    // Same widths as the HTML sheet (9% number, 15% for each of the three quantities), right to left: בנשקייה, מנופק, מצבה.
    const NO_W = colW * 0.09;
    const QTY_W = colW * 0.15;
    const QTYS_W = QTY_W * 3;

    [session.rows.slice(0, half), session.rows.slice(half)].forEach((list, col) => {
      const right = RIGHT - col * (colW + GAP);
      const left = right - colW;
      doc.rect(left, tableTop, colW, HEAD_H).fill(GREY);
      box(doc, left, tableTop, colW, HEAD_H);
      drawText(doc, 'מס"ד', { right, left: right - NO_W, y: tableTop + 5, size: 9, bold: true, center: true });
      drawText(doc, 'שם פריט', { right: right - NO_W, left: left + QTYS_W, y: tableTop + 5, size: 9, bold: true, center: true });
      QTY_HEADS.forEach((head, k) => {
        drawText(doc, head, { right: left + QTYS_W - k * QTY_W, left: left + QTYS_W - (k + 1) * QTY_W, y: tableTop + 5, size: 8.5, bold: true, center: true });
      });
      for (let i = 0; i < half; i++) {
        const y = tableTop + HEAD_H + i * rowH;
        const row = list[i];
        box(doc, left, y, colW, rowH);
        doc.lineWidth(0.8).moveTo(right - NO_W, y).lineTo(right - NO_W, y + rowH).stroke();
        for (let k = 0; k < 3; k++) {
          const x = left + QTYS_W - k * QTY_W;
          doc.lineWidth(0.8).moveTo(x, y).lineTo(x, y + rowH).stroke();
        }
        if (!row) continue;
        const ty = y + (rowH - size) / 2 - 1;
        const no = col * half + i + 1;
        drawText(doc, String(no), { right, left: right - NO_W, y: ty, size, center: true });
        drawFitted(doc, row.itemName, { right: right - NO_W - 5, left: left + QTYS_W + 5, y: ty, size, minSize: 5.5 });
        const figures = [row.nashkiyaQty === null ? '' : String(row.nashkiyaQty), String(row.issued), String(row.authorizedQty)];
        figures.forEach((figure, k) => {
          drawText(doc, figure, { right: left + QTYS_W - k * QTY_W, left: left + QTYS_W - (k + 1) * QTY_W, y: ty, size, bold: true, center: true });
        });
      }
    });

    const partyW = (WIDTH - GAP) / 2;
    const parties = [
      { title: 'אחראי משק ארמון', name: session.responsibleName, pn: session.responsiblePn, rank: session.responsibleRank, image: session.responsibleSignatureImage },
      { title: 'בעל תפקיד ארמון', name: session.officerName, pn: session.officerPn, rank: session.officerRank, image: session.officerSignatureImage },
    ];
    parties.forEach((p, i) => {
      const right = RIGHT - i * (partyW + GAP);
      const left = right - partyW;
      box(doc, left, partiesTop, partyW, PARTY_H);
      doc.rect(left, partiesTop, partyW, 20).fill(GREY);
      box(doc, left, partiesTop, partyW, 20);
      drawText(doc, p.title, { right: right - 7, y: partiesTop + 5, size: 10, bold: true });
      drawField(doc, 'שם ומשפחה', p.name ?? '', right, left, partiesTop + 26, 62);
      drawField(doc, 'מ.א.', p.pn ?? '', right, left, partiesTop + 26 + 20, 62);
      drawField(doc, 'דרגה', p.rank ?? '', right, left, partiesTop + 26 + 40, 62);
      const sy = partiesTop + 26 + 62;
      drawSignatureSlot(doc, p.image, left + 7, sy, partyW - 14, partiesTop + PARTY_H - 7 - sy, 'ממתין לחתימה');
    });

    drawFooter(doc, unit.name, formatDate(session.sessionDate));
    doc.end();
  });
}
