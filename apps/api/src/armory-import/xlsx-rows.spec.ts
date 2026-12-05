import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { openXlsx, type XlsxRow } from './xlsx-rows';

/** A workbook written by hand, so each XML shape Excel and Google Sheets produce can be fed to the reader as is. */
async function workbook(sheetData: string, shared = '', sheetName = 'צלמ'): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', `<workbook><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>');
  if (shared) zip.file('xl/sharedStrings.xml', `<sst>${shared}</sst>`);
  zip.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData>${sheetData}</sheetData><rowBreaks count="0"/></worksheet>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function read(file: Buffer): Promise<{ name: string; rows: { number: number; cells: [number, string][] }[] }> {
  const [sheet] = await openXlsx(file);
  const rows: XlsxRow[] = [];
  for await (const row of sheet!.rows()) rows.push(row);
  return { name: sheet!.name, rows: rows.map((r) => ({ number: r.number, cells: [...r.cells] })) };
}

describe('openXlsx', () => {
  it('reads shared strings (also split into runs), inline strings, formula text and numbers, with entities', async () => {
    const shared = '<si><t>שלום</t></si><si><r><rPr><b/></rPr><t xml:space="preserve">M-4 </t></r><r><t>&quot;קלע&quot;</t></r><rPh><t>x</t></rPh></si>';
    const data = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>א &amp; ב</t></is></c><c r="E1"><v>8.501006E6</v></c><c r="F1" t="str"><f>A1</f><v>נוסחה</v></c><c r="AA1"><v>946238</v></c></row>';
    const { name, rows } = await read(await workbook(data, shared));
    expect(name).toBe('צלמ');
    expect(rows).toEqual([{ number: 1, cells: [[1, 'שלום'], [2, 'M-4 "קלע"'], [3, 'א & ב'], [5, '8501006'], [6, 'נוסחה'], [27, '946238']] }]);
  });

  it('skips rows that only carry formatting, self-closing or not, and keeps real row numbers', async () => {
    const data = '<row r="1"><c r="A1"><v>1</v></c></row><row r="2" spans="1:3"/><row r="3"><c r="A3" s="4"/><c r="B3" s="4"></c></row><row r="900"><c r="B900"><v>2</v></c></row>';
    expect((await read(await workbook(data))).rows.map((r) => r.number)).toEqual([1, 900]);
  });

  it('keeps every row of a sheet far larger than a chunk, whatever the chunk boundaries cut', async () => {
    const filled = Array.from({ length: 5_000 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>שורה ${i + 1}</t></is></c></row>`).join('');
    const blank = Array.from({ length: 50_000 }, (_, i) => `<row r="${5_001 + i}"><c r="A${5_001 + i}" s="3"/></row>`).join('');
    const { rows } = await read(await workbook(filled + blank));
    expect(rows).toHaveLength(5_000);
    expect(rows.every((r, i) => r.number === i + 1 && r.cells[0]?.[1] === `שורה ${i + 1}`)).toBe(true);
  });

  it('refuses a file that is not a workbook', async () => {
    await expect(openXlsx(Buffer.from('PK nope'))).rejects.toThrow();
    const zip = new JSZip();
    zip.file('a.txt', 'x');
    await expect(openXlsx(await zip.generateAsync({ type: 'nodebuffer' }))).rejects.toThrow();
  });
});
