import { openXlsx, type XlsxRow } from './xlsx-rows';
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

function columnsOf(header: XlsxRow): Map<Column, number> | null {
  const found = new Map<Column, number>();
  for (const [col, value] of header.cells) {
    const text = normalizeName(value).replace(/\.$/, '');
    for (const [key, name] of Object.entries(HEADERS) as [Column, string][]) {
      if (!found.has(key) && text === name.replace(/\.$/, '')) found.set(key, col);
    }
  }
  // The minimum that identifies who holds what; phone, receipt and notes are optional.
  return found.has('item') && found.has('serial') && found.has('firstName') && found.has('lastName') ? found : null;
}

export type ParsedSheet = { sheetName: string; rows: SheetRow[]; hasReceiptColumn: boolean };

function readRow(row: XlsxRow, cols: Map<Column, number>): SheetRow | null {
  const text = (key: Column): string => row.cells.get(cols.get(key) ?? 0) ?? '';
  const itemName = normalizeName(text('item'));
  const firstName = normalizeName(text('firstName'));
  const lastName = normalizeName(text('lastName'));
  const serial = text('serial');
  if (!itemName && !firstName && !lastName && !serial) return null;
  return {
    rowNumber: row.number,
    itemName,
    serial: serial || null,
    firstName,
    lastName,
    company: normalizeName(text('company')),
    phone: text('phone') || null,
    personalNumber: normalizePersonalNumber(text('personalNumber')),
    receiptNo: text('receipt') || null,
    notes: text('notes') || null,
  };
}

const NAMED = /^צלמ?$/;

/**
 * The holdings sheet: the tab called צלמ, or any tab with the same header row when there is no such tab. Empty lines are
 * skipped; a line is kept as long as anything identifies an item or a person. Read row by row (see `openXlsx`): the
 * armory's own צלמ tab is formatted down to a million empty rows, and only that tab is read.
 */
export async function parseArmoryFile(file: Buffer): Promise<ParsedSheet | null> {
  const sheets = await openXlsx(file);
  const ordered = [...sheets].sort((a, b) => Number(NAMED.test(normalizeName(b.name))) - Number(NAMED.test(normalizeName(a.name))));
  for (const sheet of ordered) {
    let cols: Map<Column, number> | null = null;
    const rows: SheetRow[] = [];
    for await (const row of sheet.rows()) {
      if (!cols) {
        // The header is the sheet's first row; a tab that starts with anything else is not this one.
        cols = row.number === 1 ? columnsOf(row) : null;
        if (!cols) break;
        continue;
      }
      const read = readRow(row, cols);
      if (!read) continue;
      if (rows.length >= MAX_ROWS) throw new RangeError(`הגיליון ארוך מ-${MAX_ROWS} שורות`);
      rows.push(read);
    }
    if (cols) return { sheetName: sheet.name, rows, hasReceiptColumn: cols.has('receipt') };
  }
  return null;
}
