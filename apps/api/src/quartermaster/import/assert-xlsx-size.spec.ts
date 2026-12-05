import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { assertXlsxSize, MAX_UNPACKED_BYTES } from './assert-xlsx-size';

describe('assertXlsxSize', () => {
  it('lets an ordinary workbook through', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('a').addRow(['x']);
    await expect(assertXlsxSize(Buffer.from(await wb.xlsx.writeBuffer()))).resolves.toBeUndefined();
  });

  it('refuses a small file that unpacks huge, saying why', async () => {
    const zip = new JSZip();
    zip.file('xl/worksheets/sheet1.xml', '<row/>'.repeat(Math.ceil(MAX_UNPACKED_BYTES / 6) + 10));
    const file = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(file.byteLength).toBeLessThan(200_000);
    await expect(assertXlsxSize(file)).rejects.toThrow('שורות ריקות');
  });

  it('refuses what is not a zip at all', async () => {
    await expect(assertXlsxSize(Buffer.from('PK nope'))).rejects.toThrow('xlsx תקין');
  });
});
