import PDFDocument from 'pdfkit';
import type { Unit } from '../battalion/battalion.service';
import { drawText, registerHebrewFonts, widthOfText, wrapText } from '../common/pdf-text';
import {
  formatDate,
  formatTime,
  paginate,
  ROWS_PER_PAGE,
  WORDING_1008,
  type FormForPrint,
  type SheetWording,
} from './issue-form.html';

type Doc = InstanceType<typeof PDFDocument>;
type FormLine = FormForPrint['lines'][number];

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 34;
const LEFT = MARGIN;
const RIGHT = PAGE_W - MARGIN;
const WIDTH = RIGHT - LEFT;

const BODY = 9;
const SMALL = 9;
const LINE = 11.5;
const PAD = 3;
const MIN_ROW = 16;
const GREY = '#e8e8e8';
const MUTED = '#777777';

/** Right to left, as on the paper form: מס"ד, תיאור, י"ח, כמות, מזהה, הערות. Widths are shares of the table. */
const COLS = [
  { key: 'no', share: 0.08, head: 'מס"ד' },
  { key: 'desc', share: 0.32, head: 'תיאור' },
  { key: 'unit', share: 0.08, head: 'י"ח' },
  { key: 'qty', share: 0.08, head: 'כמות' },
  { key: 'id', share: 0.18, head: 'מזהה (מסד / צ׳)' },
  { key: 'remarks', share: 0.26, head: 'הערות' },
] as const;
type ColKey = (typeof COLS)[number]['key'];

function columnEdges(): Record<ColKey, { right: number; left: number }> {
  let x = RIGHT;
  const out = {} as Record<ColKey, { right: number; left: number }>;
  for (const c of COLS) {
    out[c.key] = { right: x, left: x - c.share * WIDTH };
    x -= c.share * WIDTH;
  }
  return out;
}
const EDGES = columnEdges();

/** The drawing pad stores a data URL; anything else is shown as unsigned rather than failing the whole form. */
function signatureBuffer(dataUrl: string | null): Buffer | null {
  const m = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? '');
  return m?.[1] ? Buffer.from(m[1], 'base64') : null;
}

function hline(doc: Doc, x1: number, x2: number, y: number, width = 0.8): void {
  doc.lineWidth(width).strokeColor('#000').moveTo(x1, y).lineTo(x2, y).stroke();
}

function box(doc: Doc, x: number, y: number, w: number, h: number, fill?: string): void {
  if (fill) doc.rect(x, y, w, h).fill(fill);
  doc.lineWidth(0.8).strokeColor('#000').rect(x, y, w, h).stroke();
}

/** What a row's cells wrap to, and so how tall the row is. */
function layoutRow(doc: Doc, line: FormLine): { cells: Partial<Record<ColKey, string[]>>; height: number } {
  const inner = (k: ColKey): number => EDGES[k].right - EDGES[k].left - PAD * 2;
  const cells: Partial<Record<ColKey, string[]>> = {
    desc: wrapText(doc, line.itemNameSnapshot, inner('desc'), BODY),
    unit: wrapText(doc, line.unitOfMeasure, inner('unit'), BODY),
    id: wrapText(doc, line.serialSnapshot ?? '', inner('id'), BODY),
    remarks: wrapText(doc, line.lineNotes ?? '', inner('remarks'), BODY),
  };
  const most = Math.max(1, ...Object.values(cells).map((l) => l?.length ?? 0));
  return { cells, height: Math.max(MIN_ROW, PAD * 2 + most * LINE - (LINE - BODY)) };
}

function drawLines(doc: Doc, lines: string[] | undefined, k: ColKey, y: number, center = false): void {
  (lines ?? []).forEach((text, i) =>
    drawText(doc, text, {
      right: EDGES[k].right - PAD,
      left: EDGES[k].left + PAD,
      y: y + PAD + i * LINE,
      size: BODY,
      center,
    }),
  );
}

function drawField(doc: Doc, label: string, value: string, right: number, left: number, y: number): void {
  drawText(doc, label, { right: right - 7, y: y + 3, size: SMALL });
  const lineLeft = left + 7;
  const lineRight = right - 7 - 58;
  drawText(doc, value, { right: lineRight - 4, y: y + 1, size: BODY, bold: true });
  hline(doc, lineLeft, lineRight, y + 17, 0.6);
}

function drawParty(
  doc: Doc,
  p: { title: string; name: string; personalNumber: string | null; date: string; signature?: { image: Buffer | null } },
  right: number,
  left: number,
  top: number,
  height: number,
): void {
  box(doc, left, top, right - left, height);
  doc.rect(left, top, right - left, 20).fill(GREY);
  box(doc, left, top, right - left, 20);
  drawText(doc, p.title, { right: right - 7, y: top + 5, size: 10, bold: true });
  drawField(doc, 'שם', p.name, right, left, top + 28);
  drawField(doc, "מס' אישי", p.personalNumber ?? '', right, left, top + 28 + 21);
  drawField(doc, 'תאריך', p.date, right, left, top + 28 + 42);
  if (p.signature) {
    const sx = left + 7;
    const sy = top + 28 + 42 + 26;
    const sw = right - left - 14;
    const sh = top + height - 7 - sy;
    doc.lineWidth(0.8).strokeColor('#000').rect(sx, sy, sw, sh).stroke();
    let drawn = false;
    if (p.signature.image) {
      try {
        doc.image(p.signature.image, sx + 4, sy + 4, { fit: [sw - 8, sh - 8], align: 'center', valign: 'center' });
        drawn = true;
      } catch {
        // A stored image that will not decode must not take the whole form down with it.
      }
    }
    if (!drawn) {
      drawText(doc, p.signature.image ? 'החתימה לא נקראה' : 'לא נחתם', { right: sx + sw, left: sx, y: sy + sh / 2 - 5, size: SMALL, color: MUTED, center: true });
    }
  }
}

const PARTIES_H = 168;
const FOOTER_H = 20;

function drawSheet(
  doc: Doc,
  form: FormForPrint,
  unit: Unit,
  companyName: string,
  wording: SheetWording,
  page: { lines: { line: FormLine; height: number; cells: Partial<Record<ColKey, string[]>> }[]; firstNo: number; no: number; count: number },
  notes: string[],
  declaration: string[],
): void {
  // Masthead: the unit number top-left, opposite the title, as on the paper form.
  drawText(doc, unit.number, { right: LEFT + 56, left: LEFT, y: MARGIN, size: 15, bold: true, center: true });
  drawText(doc, 'גדוד', { right: LEFT + 56, left: LEFT, y: MARGIN + 19, size: 8.5, center: true });
  drawText(doc, wording.title, { right: RIGHT, left: LEFT, y: MARGIN + 6, size: 16, bold: true, center: true });
  hline(doc, LEFT, RIGHT, MARGIN + 38, 1.6);

  // מס קבלה / פלוגה / מס' נייד.
  const hdrTop = MARGIN + 38;
  const hdrH = 36;
  box(doc, LEFT, hdrTop, WIDTH, hdrH);
  const third = WIDTH / 3;
  const cells: [string, string][] = [
    ['מס קבלה', form.receiptNo ?? ''],
    ['פלוגה', companyName],
    ["מס' נייד", form.phoneSnapshot ?? ''],
  ];
  cells.forEach(([label, value], i) => {
    const r = RIGHT - i * third;
    if (i > 0) doc.lineWidth(0.8).moveTo(r, hdrTop).lineTo(r, hdrTop + hdrH).stroke();
    drawText(doc, label, { right: r - 7, y: hdrTop + 4, size: SMALL });
    drawText(doc, value, { right: r - 7, y: hdrTop + 17, size: BODY, bold: true });
  });

  // Items table.
  const tableTop = hdrTop + hdrH + 8;
  const headH = 22;
  doc.rect(LEFT, tableTop, WIDTH, headH).fill(GREY);
  box(doc, LEFT, tableTop, WIDTH, headH);
  for (const c of COLS) {
    drawText(doc, c.head, { right: EDGES[c.key].right, left: EDGES[c.key].left, y: tableTop + 6, size: 9.5, bold: true, center: true });
  }
  let y = tableTop + headH;
  const row = (height: number, no: number, blank: boolean): void => {
    box(doc, LEFT, y, WIDTH, height);
    for (const c of COLS.slice(1)) doc.lineWidth(0.8).moveTo(EDGES[c.key].right, y).lineTo(EDGES[c.key].right, y + height).stroke();
    drawText(doc, String(no), {
      right: EDGES.no.right,
      left: EDGES.no.left,
      y: y + PAD,
      size: BODY,
      center: true,
      color: blank ? MUTED : undefined,
    });
  };
  page.lines.forEach((entry, i) => {
    row(entry.height, page.firstNo + i, false);
    drawLines(doc, entry.cells.desc, 'desc', y);
    drawLines(doc, entry.cells.unit, 'unit', y, true);
    drawText(doc, String(entry.line.quantity), { right: EDGES.qty.right, left: EDGES.qty.left, y: y + PAD, size: BODY, center: true });
    drawLines(doc, entry.cells.id, 'id', y);
    drawLines(doc, entry.cells.remarks, 'remarks', y);
    y += entry.height;
  });

  // The paper form keeps ruled empty rows for a line added by hand, into whatever room the real rows leave.
  const bottomOfBody = PAGE_H - MARGIN - FOOTER_H - 8 - PARTIES_H - 8 - declaration.length * 13 - 8 - (notes.length ? notes.length * 13 + 8 : 0);
  const spare = Math.max(0, Math.floor((bottomOfBody - y) / MIN_ROW));
  const blanks = Math.min(Math.max(0, ROWS_PER_PAGE - page.lines.length), spare);
  for (let i = 0; i < blanks; i++) {
    row(MIN_ROW, page.firstNo + page.lines.length + i, true);
    y += MIN_ROW;
  }
  y += 8;

  if (notes.length) {
    notes.forEach((text, i) => drawText(doc, text, { right: RIGHT, y: y + i * 13, size: SMALL }));
    y += notes.length * 13 + 8;
  }
  declaration.forEach((text, i) => drawText(doc, text, { right: RIGHT, y: y + i * 13, size: SMALL }));

  // The two parties: the lender on the right, the borrower on the left with the signature.
  const partiesTop = PAGE_H - MARGIN - FOOTER_H - 8 - PARTIES_H;
  const gap = 10;
  const mid = LEFT + WIDTH / 2;
  drawParty(
    doc,
    { title: 'פרטי החייל המשאיל', name: form.issuedByNameSnapshot, personalNumber: form.issuerPersonalNumber, date: formatDate(form.signedAt) },
    RIGHT,
    mid + gap / 2,
    partiesTop,
    PARTIES_H,
  );
  drawParty(
    doc,
    {
      title: 'פרטי החייל השואל',
      name: form.soldierNameSnapshot,
      personalNumber: form.personalNumberSnapshot,
      date: `${formatDate(form.signedAt)} ${formatTime(form.signedAt)}`,
      signature: { image: signatureBuffer(form.signatureImage) },
    },
    mid - gap / 2,
    LEFT,
    partiesTop,
    PARTIES_H,
  );

  // Footer.
  const footTop = PAGE_H - MARGIN - FOOTER_H;
  hline(doc, LEFT, RIGHT, footTop, 0.8);
  drawText(doc, `הופק ממערכת הלוגיסטיקה של ${unit.name}${page.count > 1 ? ` · עמוד ${page.no} מתוך ${page.count}` : ''}`, {
    right: RIGHT,
    y: footTop + 5,
    size: 8.5,
  });
  const stamp = `${formatDate(form.signedAt)} ${formatTime(form.signedAt)}`;
  drawText(doc, stamp, { right: LEFT + widthOfText(doc, stamp, 8.5), y: footTop + 5, size: 8.5 });
}

/**
 * The same sheets as the HTML print page, drawn as a real PDF so a phone that cannot print a web page (an installed
 * web app on iOS) can still share, print or save the form. One sheet per page, a long form continuing on whole
 * further sheets, and many forms one after another for a company's batch. The Hebrew font travels inside the file.
 */
export function buildIssueFormsPdf(
  forms: readonly FormForPrint[],
  unit: Unit,
  nameOf: (code: string) => string | undefined,
  title: string,
  wordingOf: SheetWording | ((form: FormForPrint) => SheetWording) = WORDING_1008,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: title }, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    registerHebrewFonts(doc);

    for (const form of forms) {
      const wording = typeof wordingOf === 'function' ? wordingOf(form) : wordingOf;
      const laid = form.lines.map((line) => ({ line, ...layoutRow(doc, line) }));
      const heights = new Map(laid.map((e) => [e.line, e.height]));
      const declaration = wrapText(doc, wording.declaration, WIDTH, SMALL);
      const notes = form.notes ? wrapText(doc, `הערות: ${form.notes}`, WIDTH, SMALL) : [];
      const tableTop = MARGIN + 38 + 36 + 8 + 22;
      const budget =
        PAGE_H - MARGIN - FOOTER_H - 8 - PARTIES_H - 8 - declaration.length * 13 - 8 - (notes.length ? notes.length * 13 + 8 : 0) - tableTop;
      const pages = paginate(laid, (e) => heights.get(e.line) ?? MIN_ROW, budget);
      let firstNo = 1;
      pages.forEach((lines, i) => {
        doc.addPage({ size: 'A4', margin: 0 });
        drawSheet(
          doc,
          form,
          unit,
          nameOf(form.companySnapshot) ?? form.companySnapshot,
          wording,
          { lines, firstNo, no: i + 1, count: pages.length },
          notes,
          declaration,
        );
        firstNo += lines.length;
      });
    }
    doc.end();
  });
}
