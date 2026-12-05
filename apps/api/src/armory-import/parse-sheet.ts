import ExcelJS from 'exceljs';
import { orderedXlsx } from './ordered-xlsx';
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

function columnsOf(header: ExcelJS.Row): Map<Column, number> | null {
  const found = new Map<Column, number>();
  header.eachCell((cell, col) => {
    const text = normalizeName(cellText(cell)).replace(/\.$/, '');
    for (const [key, name] of Object.entries(HEADERS) as [Column, string][]) {
      if (!found.has(key) && text === name.replace(/\.$/, '')) found.set(key, col);
    }
  });
  // The minimum that identifies who holds what; phone, receipt and notes are optional.
  return found.has('item') && found.has('serial') && found.has('firstName') && found.has('lastName') ? found : null;
}

export type ParsedSheet = { sheetName: string; rows: SheetRow[]; hasReceiptColumn: boolean };

function readRow(row: ExcelJS.Row, cols: Map<Column, number>): SheetRow | null {
  const text = (key: Column): string => {
    const col = cols.get(key);
    return col ? cellText(row.getCell(col)) : '';
  };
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

/**
 * The holdings sheet: the tab called צלמ (or any tab with the same header row, the first one that has it wins).
 * Empty lines are skipped; a line is kept as long as anything identifies an item or a person.
 *
 * Read as a stream, row by row, never as a whole workbook: the armory's own file has a צלמ tab formatted down to a
 * million empty rows (65 MB of XML in a 3 MB file), and loading that into memory needed about 850 MB and crashed the
 * server. Streaming it takes a small fraction of that, because empty rows are dropped as they pass.
 */
export async function parseArmoryFile(file: Buffer): Promise<ParsedSheet | null> {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(await orderedXlsx(file), {
    worksheets: 'emit',
    sharedStrings: 'cache',
    styles: 'ignore',
    hyperlinks: 'ignore',
    entries: 'emit',
  });
  let found: (ParsedSheet & { named: boolean }) | null = null;
  let tooMany = false;
  // Every sheet is drained, wanted or not: the stream only moves on as it is read.
  for await (const sheet of reader) {
    const sheetName = (sheet as unknown as { name: string }).name;
    const named = /^צלמ?$/.test(normalizeName(sheetName));
    let cols: Map<Column, number> | null = null;
    let rows: SheetRow[] = [];
    for await (const row of sheet) {
      if (row.number === 1) {
        // A tab with the right name beats an earlier look-alike; otherwise the first with the right headers stays.
        cols = found && (found.named || !named) ? null : columnsOf(row);
        continue;
      }
      if (!cols || tooMany) continue;
      const read = readRow(row, cols);
      if (!read) continue;
      if (rows.length >= MAX_ROWS) {
        tooMany = true;
        rows = [];
        continue;
      }
      rows.push(read);
    }
    if (cols) found = { sheetName, rows, hasReceiptColumn: cols.has('receipt'), named };
  }
  if (tooMany) throw new RangeError(`הגיליון ארוך מ-${MAX_ROWS} שורות`);
  return found ? { sheetName: found.sheetName, rows: found.rows, hasReceiptColumn: found.hasReceiptColumn } : null;
}
