import type ExcelJS from 'exceljs';
import { normalizeName, normalizePersonalNumber } from './normalize';

export type ParsedLine = { item: string; quantity: number; note: string | null };

export type ParsedSoldier = {
  sheet: string;
  row: number;
  name: string;
  personalNumber: string | null;
  phone: string | null;
  lines: ParsedLine[];
};

export type ParsedCompanyTab = { sheet: string; columns: string[]; soldiers: ParsedSoldier[] };

/** `rasapNames` has one name for most companies, several where there are several, and none for a block like `רפואה`. */
export type ParsedRasapBlock = { sheet: string; title: string; company: string; rasapNames: string[]; lines: ParsedLine[] };

export type ParsedWorkbook = {
  /** Catalog rows of the summary: name and מצבה (null when the sheet leaves it blank). */
  summary: { name: string; stock: number | null }[];
  companyTabs: ParsedCompanyTab[];
  rasapBlocks: ParsedRasapBlock[];
  /** Things the file said that could not be read, with where, for the person to see before anything is saved. */
  problems: string[];
};

/** Far above anything real, so a hostile or broken file cannot make the parse run away. */
const MAX_ROWS = 3000;
const MAX_COLS = 200;
/** What the sheet leaves in unused columns. */
const PLACEHOLDER = 'פריט חדש';

type Cell = { value: ExcelJS.CellValue };

function text(cell: Cell | undefined): string {
  let v: unknown = cell?.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && v !== null && 'result' in v) v = (v as { result: unknown }).result;
  if (typeof v === 'object' && v !== null && 'richText' in v) v = (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
  if (v instanceof Date) return '';
  return v === null || v === undefined ? '' : String(v).trim();
}

/** The cells of one row as strings, by 1-based column, for the first `cols` columns. */
function rowTexts(ws: ExcelJS.Worksheet, rowNo: number, cols: number): string[] {
  const row = ws.getRow(rowNo);
  const out: string[] = [''];
  for (let c = 1; c <= cols; c++) out.push(text(row.getCell(c)));
  return out;
}

function limits(ws: ExcelJS.Worksheet): { rows: number; cols: number } {
  return { rows: Math.min(ws.rowCount, MAX_ROWS), cols: Math.min(ws.columnCount, MAX_COLS) };
}

/** A quantity cell: nothing is nothing; a whole number above zero is a quantity; anything else is reported. */
function quantity(raw: string, where: string, problems: string[]): number | null {
  if (raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    problems.push(`${where}: "${raw}" אינו מספר`);
    return null;
  }
  if (n === 0) return null;
  if (!Number.isInteger(n) || n < 0) {
    problems.push(`${where}: הכמות ${raw} אינה מספר שלם חיובי`);
    return null;
  }
  return n;
}

function parseCompanyTab(ws: ExcelJS.Worksheet, headerRow: number, header: string[], problems: string[]): ParsedCompanyTab {
  const { rows, cols } = limits(ws);
  const nameCol = header.indexOf('שם החייל');
  const pnCol = header.findIndex((h) => h === 'מ.א' || h === 'מ.א.');
  const phoneCol = header.indexOf('טלפון');
  const notesCol = header.indexOf('הערות');
  const firstItemCol = Math.max(notesCol, header.indexOf('טלפון'), pnCol, nameCol) + 1;

  const columns: { col: number; name: string }[] = [];
  for (let c = firstItemCol; c <= cols; c++) {
    const name = normalizeName(header[c] ?? '');
    if (name && name !== PLACEHOLDER) columns.push({ col: c, name });
  }

  const soldiers: ParsedSoldier[] = [];
  for (let r = headerRow + 1; r <= rows; r++) {
    const cells = rowTexts(ws, r, cols);
    const name = normalizeName(cells[nameCol] ?? '');
    if (!name || /^סה["״]?כ/.test(name)) continue;
    const lines: ParsedLine[] = [];
    for (const { col, name: item } of columns) {
      const q = quantity(cells[col] ?? '', `${ws.name}, שורה ${r}, ${item}`, problems);
      if (q !== null) lines.push({ item, quantity: q, note: null });
    }
    soldiers.push({
      sheet: ws.name,
      row: r,
      name,
      personalNumber: pnCol > 0 ? normalizePersonalNumber(cells[pnCol]) : null,
      phone: phoneCol > 0 ? (cells[phoneCol]?.trim() || null) : null,
      lines,
    });
  }
  return { sheet: ws.name, columns: columns.map((c) => c.name), soldiers };
}

function parseSummary(ws: ExcelJS.Worksheet, headerRow: number, header: string[], problems: string[]): ParsedWorkbook['summary'] {
  const { rows } = limits(ws);
  const nameCol = header.indexOf('פריט');
  const stockCol = header.indexOf('מצבה');
  const out: ParsedWorkbook['summary'] = [];
  for (let r = headerRow + 1; r <= rows; r++) {
    const cells = rowTexts(ws, r, stockCol);
    const name = normalizeName(cells[nameCol] ?? '');
    if (!name) continue;
    const raw = cells[stockCol] ?? '';
    const stock = quantity(raw, `${ws.name}, שורה ${r}, מצבה של ${name}`, problems);
    out.push({ name, stock });
  }
  return out;
}

/**
 * `פלוגה א · רס״פ אלון חגי` into the company and the names. A title with no name (`רפואה`) has none; a company with
 * several writes them after one `רס״פ` joined by a comma, slash, plus or ampersand (`מפקדה · רס״פ סלאח, יוסי`), or as
 * a `רס״פ` after each `·`. A conjunction written into the name itself is left alone: it may be part of a name.
 */
export function parseBlockTitle(title: string): { company: string; rasapNames: string[] } {
  const [companyPart = '', ...rest] = title.split('·');
  const names: string[] = [];
  for (const segment of rest) {
    const m = /רס["״'׳]?פ(?:ים)?\s+(.+)/.exec(segment);
    if (!m?.[1]) continue;
    for (const part of m[1].split(/[,،/+&]/)) {
      const name = normalizeName(part).replace(/^רס["״'׳]?פ\s+/, '');
      if (name && !names.includes(name)) names.push(name);
    }
  }
  return { company: normalizeName(companyPart), rasapNames: names };
}

function parseRasaps(ws: ExcelJS.Worksheet, headerRow: number, starts: number[], problems: string[]): ParsedRasapBlock[] {
  const { rows, cols } = limits(ws);
  const blocks: ParsedRasapBlock[] = [];
  for (const start of starts) {
    const titleCells = rowTexts(ws, headerRow - 1, cols);
    const title = titleCells[start] ?? '';
    const { company, rasapNames } = parseBlockTitle(title);
    const lines: ParsedLine[] = [];
    for (let r = headerRow + 1; r <= rows; r++) {
      const cells = rowTexts(ws, r, Math.min(start + 2, cols));
      const item = normalizeName(cells[start] ?? '');
      if (!item) continue;
      const q = quantity(cells[start + 1] ?? '', `${ws.name}, ${company || title}, שורה ${r}, ${item}`, problems);
      if (q !== null) lines.push({ item, quantity: q, note: cells[start + 2] ? cells[start + 2] ?? null : null });
    }
    if (company) blocks.push({ sheet: ws.name, title, company, rasapNames, lines });
  }
  return blocks;
}

/**
 * Reads the battalion's logistics workbook by what each sheet looks like, not by what it is called: a sheet with a
 * `שם החייל` header is a company tab, one with `פריט` and `מצבה` is the summary, and one with repeated
 * `פריט | כמות | הערה` triples is the רס"פים. Anything else (the history, a scratch sheet) is ignored.
 * Nothing here knows the database; it only says what the file contains.
 */
export function parseWorkbook(wb: ExcelJS.Workbook): ParsedWorkbook {
  const result: ParsedWorkbook = { summary: [], companyTabs: [], rasapBlocks: [], problems: [] };
  for (const ws of wb.worksheets) {
    const { cols } = limits(ws);
    const scanTo = Math.min(ws.rowCount, 15);
    for (let r = 1; r <= scanTo; r++) {
      const header = rowTexts(ws, r, cols).map((h) => normalizeName(h));
      if (header.includes('שם החייל') && header.some((h) => h === 'מ.א' || h === 'מ.א.')) {
        result.companyTabs.push(parseCompanyTab(ws, r, header, result.problems));
        break;
      }
      if (header.includes('פריט') && header.includes('מצבה')) {
        result.summary.push(...parseSummary(ws, r, header, result.problems));
        break;
      }
      const starts: number[] = [];
      for (let c = 1; c + 2 <= cols; c++) if (header[c] === 'פריט' && header[c + 1] === 'כמות' && header[c + 2] === 'הערה') starts.push(c);
      if (starts.length > 0 && r > 1) {
        result.rasapBlocks.push(...parseRasaps(ws, r, starts, result.problems));
        break;
      }
    }
  }
  return result;
}
