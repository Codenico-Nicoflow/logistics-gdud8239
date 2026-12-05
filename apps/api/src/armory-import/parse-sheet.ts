import type ExcelJS from 'exceljs';
import { normalizeName, normalizePersonalNumber } from '../quartermaster/import/normalize';

/** One line of the sheet: a soldier holds one unit of one item. */
export type SheetRow = {
  rowNumber: number;
  itemName: string;
  serial: string | null;
  firstName: string;
  lastName: string;
  company: string;
  phone: string | null;
  personalNumber: string | null;
  receiptNo: string | null;
  notes: string | null;
};

export const MAX_ROWS = 20_000;

/** Header text (trimmed) of each column the import reads. The sheet is found by these, not by its tab name. */
const HEADERS = {
  item: 'סוג',
  serial: 'מסד',
  firstName: 'שם',
  lastName: 'שם משפחה',
  company: 'פלוגה',
  phone: 'טלפון',
  personalNumber: 'מ.א.',
  receipt: 'קבלה',
  notes: 'הערה',
} as const;

type Column = keyof typeof HEADERS;

export function cellText(cell: ExcelJS.Cell | undefined): string {
  if (!cell) return '';
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((r) => r.text).join('').trim();
  if (typeof v === 'object' && 'text' in v) return String(v.text).trim();
  if (typeof v === 'object' && 'result' in v) return String(v.result ?? '').trim();
  if (v instanceof Date) return v.toISOString();
  return String(v).trim();
}

function columnsOf(sheet: ExcelJS.Worksheet): Map<Column, number> | null {
  const found = new Map<Column, number>();
  sheet.getRow(1).eachCell((cell, col) => {
    const text = normalizeName(cellText(cell)).replace(/\.$/, '');
    for (const [key, header] of Object.entries(HEADERS) as [Column, string][]) {
      if (!found.has(key) && text === header.replace(/\.$/, '')) found.set(key, col);
    }
  });
  // The minimum that identifies who holds what; phone, receipt and notes are optional.
  return found.has('item') && found.has('serial') && found.has('firstName') && found.has('lastName') ? found : null;
}

export type ParsedSheet = { sheetName: string; rows: SheetRow[]; hasReceiptColumn: boolean };

/**
 * The holdings sheet: the tab called צלמ (or any tab with the same header row, the first one that has it wins).
 * Empty lines are skipped; a line is kept as long as anything identifies an item or a person.
 */
export function parseArmorySheet(wb: ExcelJS.Workbook): ParsedSheet | null {
  const ordered = [...wb.worksheets].sort((a, b) => Number(/^צלמ?$/.test(normalizeName(b.name))) - Number(/^צלמ?$/.test(normalizeName(a.name))));
  for (const sheet of ordered) {
    const cols = columnsOf(sheet);
    if (!cols) continue;
    const text = (row: ExcelJS.Row, key: Column): string => {
      const col = cols.get(key);
      return col ? cellText(row.getCell(col)) : '';
    };
    const rows: SheetRow[] = [];
    let tooMany = false;
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1 || tooMany) return;
      const itemName = normalizeName(text(row, 'item'));
      const firstName = normalizeName(text(row, 'firstName'));
      const lastName = normalizeName(text(row, 'lastName'));
      const serial = text(row, 'serial');
      if (!itemName && !firstName && !lastName && !serial) return;
      if (rows.length >= MAX_ROWS) {
        tooMany = true;
        return;
      }
      rows.push({
        rowNumber,
        itemName,
        serial: serial || null,
        firstName,
        lastName,
        company: normalizeName(text(row, 'company')),
        phone: text(row, 'phone') || null,
        personalNumber: normalizePersonalNumber(text(row, 'personalNumber')),
        receiptNo: text(row, 'receipt') || null,
        notes: text(row, 'notes') || null,
      });
    });
    if (tooMany) throw new RangeError(`הגיליון ארוך מ-${MAX_ROWS} שורות`);
    return { sheetName: sheet.name, rows, hasReceiptColumn: cols.has('receipt') };
  }
  return null;
}
