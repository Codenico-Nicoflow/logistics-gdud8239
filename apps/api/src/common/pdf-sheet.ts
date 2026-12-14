import type PDFDocument from 'pdfkit';
import { drawText, widthOfText } from './pdf-text';

export type Doc = InstanceType<typeof PDFDocument>;

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;
export const MARGIN = 34;
export const LEFT = MARGIN;
export const RIGHT = PAGE_W - MARGIN;
export const WIDTH = RIGHT - LEFT;
export const GREY = '#e8e8e8';
export const MUTED = '#777777';

/** The drawing pad stores a data URL; anything else is shown as unsigned rather than failing the whole document. */
export function signatureBuffer(dataUrl: string | null | undefined): Buffer | null {
  const m = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? '');
  return m?.[1] ? Buffer.from(m[1], 'base64') : null;
}

export function hline(doc: Doc, x1: number, x2: number, y: number, width = 0.8): void {
  doc.lineWidth(width).strokeColor('#000').moveTo(x1, y).lineTo(x2, y).stroke();
}

export function box(doc: Doc, x: number, y: number, w: number, h: number, fill?: string): void {
  if (fill) doc.rect(x, y, w, h).fill(fill);
  doc.lineWidth(0.8).strokeColor('#000').rect(x, y, w, h).stroke();
}

/** Draws `text` shrunk until it fits `maxWidth` (down to `minSize`), so a long name never spills into its neighbour. */
export function drawFitted(doc: Doc, text: string, o: { right: number; left: number; y: number; size: number; minSize?: number; bold?: boolean; center?: boolean }): void {
  const max = o.right - o.left;
  let size = o.size;
  while (size > (o.minSize ?? 6) && widthOfText(doc, text, size, o.bold) > max) size -= 0.5;
  drawText(doc, text, { right: o.right, left: o.left, y: o.y, size, bold: o.bold, center: o.center });
}

/** A label on the right with a ruled line holding its value, as on the paper forms. */
export function drawField(doc: Doc, label: string, value: string, right: number, left: number, y: number, labelWidth = 58): void {
  drawText(doc, label, { right: right - 7, y: y + 3, size: 9 });
  const lineLeft = left + 7;
  const lineRight = right - 7 - labelWidth;
  drawFitted(doc, value, { right: lineRight - 4, left: lineLeft, y: y + 1, size: 10.5, bold: true });
  hline(doc, lineLeft, lineRight, y + 17, 0.6);
}

/** A framed slot holding a drawn signature, or a grey note saying why there is none. */
export function drawSignatureSlot(doc: Doc, image: string | null | undefined, x: number, y: number, w: number, h: number, missing: string): void {
  doc.lineWidth(0.8).strokeColor('#000').rect(x, y, w, h).stroke();
  const buffer = signatureBuffer(image);
  let drawn = false;
  if (buffer) {
    try {
      doc.image(buffer, x + 4, y + 4, { fit: [w - 8, h - 8], align: 'center', valign: 'center' });
      drawn = true;
    } catch {
      // A stored image that will not decode must not take the whole document down with it.
    }
  }
  if (!drawn) {
    drawText(doc, image ? 'החתימה לא נקראה' : missing, { right: x + w, left: x, y: y + h / 2 - 5, size: 9, color: MUTED, center: true });
  }
}

/** The footer line every sheet ends with. */
export function drawFooter(doc: Doc, unitName: string, stamp: string): void {
  const top = PAGE_H - MARGIN - 20;
  hline(doc, LEFT, RIGHT, top, 0.8);
  drawText(doc, `הופק ממערכת הלוגיסטיקה של ${unitName}`, { right: RIGHT, y: top + 5, size: 8.5 });
  drawText(doc, stamp, { right: LEFT + widthOfText(doc, stamp, 8.5), y: top + 5, size: 8.5 });
}
