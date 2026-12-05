import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseArmoryFile } from './parse-sheet';

const HEADER = ['סוג', 'מסד', 'שם', 'שם משפחה', ' פלוגה', 'טלפון', 'מ.א.', 'קבלה', 'הערה', 'מחלקה'];

async function file(sheets: { name: string; rows: (string | number | null)[][]; blankFormatted?: number }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    for (const r of s.rows) ws.addRow(r);
    // Rows that are only formatted, as Excel leaves them when a whole column was styled.
    for (let i = 1; i <= (s.blankFormatted ?? 0); i += 1) ws.getRow(s.rows.length + i).getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('parseArmoryFile', () => {
  it('reads the rows of the צלמ tab, with text, numbers and receipt, and keeps the real row numbers', async () => {
    const parsed = await parseArmoryFile(await file([{ name: 'צלמ', rows: [HEADER, ['M-4', 946238, 'שלמה', 'אברהמס', 'א', '058-7456366', 8501006, 70], [], ['M5', null, 'שלמה', 'אברהמס', 'א']] }]));
    expect(parsed?.sheetName).toBe('צלמ');
    expect(parsed?.hasReceiptColumn).toBe(true);
    expect(parsed?.rows).toEqual([
      { rowNumber: 2, itemName: 'M-4', serial: '946238', firstName: 'שלמה', lastName: 'אברהמס', company: 'א', phone: '058-7456366', personalNumber: '8501006', receiptNo: '70', notes: null },
      { rowNumber: 4, itemName: 'M5', serial: null, firstName: 'שלמה', lastName: 'אברהמס', company: 'א', phone: null, personalNumber: null, receiptNo: null, notes: null },
    ]);
  });

  it('skips thousands of rows that are only formatted', async () => {
    const parsed = await parseArmoryFile(await file([{ name: 'צלמ', rows: [HEADER, ['M-4', 1, 'א', 'ב', 'א']], blankFormatted: 30_000 }]));
    expect(parsed?.rows).toHaveLength(1);
  });

  it('prefers the tab called צלמ over an earlier one with the same headers, and finds a look-alike when there is no such tab', async () => {
    const look = { name: 'ישן', rows: [HEADER, ['M-4', 9, 'ישן', 'ישן', 'א']] };
    const real = { name: 'צלמ', rows: [HEADER, ['M-4', 1, 'חדש', 'חדש', 'א']] };
    const other = { name: 'מסכם', rows: [['צלמ', 'מצבה']] };
    expect((await parseArmoryFile(await file([other, look, real])))?.sheetName).toBe('צלמ');
    expect((await parseArmoryFile(await file([other, look])))?.sheetName).toBe('ישן');
    expect(await parseArmoryFile(await file([other]))).toBeNull();
  });

  it('refuses something that is not a workbook', async () => {
    await expect(parseArmoryFile(Buffer.from('PK not really a zip'))).rejects.toThrow();
  });
});
