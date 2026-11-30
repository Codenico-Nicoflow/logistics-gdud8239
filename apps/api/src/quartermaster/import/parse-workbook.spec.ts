import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { normalizeName, normalizePersonalNumber } from './normalize';
import { parseBlockTitle, parseWorkbook } from './parse-workbook';

/** A workbook shaped like the battalion's: a summary, company tabs and the רס"פים, plus a sheet to be ignored. */
function sampleWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();

  const summary = wb.addWorksheet('מסכם');
  summary.addRow(['מסכם לוגיסטיקה']);
  summary.addRow([]);
  summary.addRow(['פריט', 'שם רשמי (קטלוג)', 'מצבה', 'פלוגה א']);
  summary.addRow(['ווסט לוחם', 'ערכת אפוד', 178, { formula: 'SUM(1,2)', result: 3 }]);
  summary.addRow(['שולחן', 'שולחן', null]);
  summary.addRow(["קסדה ב'", 'קסדה', 40]);

  const tab = wb.addWorksheet('פלוגה א');
  tab.addRow(['פלוגה א — ציוד אישי']);
  tab.addRow(['חיילים:', { formula: 'COUNTA(A6:A400)', result: 3 }]);
  tab.addRow([]);
  tab.addRow(['סה"כ ביחידה']);
  tab.addRow(['שם החייל', 'מ.א', 'טלפון', 'הערות', 'ווסט לוחם', 'קסדה ב׳', 'פריט חדש']);
  tab.addRow(['אדיר אסולין', '8505618', '052-1', '', 1, 2, 5]);
  tab.addRow(['אביעד שורגי', 6073289, '052-2']);
  tab.addRow(['דנה ללא מספר', null, null, null, 1, 'x']);
  tab.addRow(['סה"כ', null, null, null, 2]);

  const rasaps = wb.addWorksheet('רספים');
  rasaps.addRow(['רספים — ציוד יחידתי']);
  rasaps.addRow(['הסבר']);
  rasaps.addRow(['סה״כ יחידות:']);
  rasaps.addRow(['פלוגה א · רס״פ אלון חגי', '', '', '', 'רפואה', '', '']);
  rasaps.addRow(['פריט', 'כמות', 'הערה', '', 'פריט', 'כמות', 'הערה']);
  rasaps.addRow(['שולחן', 3, 'נלקח על ידי הסמל', '', 'חוסם עורקים', 40, '']);
  rasaps.addRow(['כסא', 0, '', '', 'תחבושת', 5, '']);

  const history = wb.addWorksheet('היסטוריה');
  history.addRow(['היסטוריית ספירות']);
  history.addRow(['תאריך', 'פריט']);
  return wb;
}

describe('normalizeName', () => {
  it('treats the sheet’s two kinds of quote and stray spaces as one name', () => {
    expect(normalizeName("  קסדה  ב׳ ")).toBe("קסדה ב'");
    expect(normalizeName('רס״פ')).toBe('רס"פ');
  });
});

describe('normalizePersonalNumber', () => {
  it('keeps the digits and says nothing when there are none', () => {
    expect(normalizePersonalNumber(' 85-05618 ')).toBe('8505618');
    expect(normalizePersonalNumber('')).toBeNull();
    expect(normalizePersonalNumber(null)).toBeNull();
  });
});

describe('parseBlockTitle', () => {
  it('splits company and רס"פ, and a title with no name has none', () => {
    expect(parseBlockTitle('פלוגה א · רס״פ אלון חגי')).toEqual({ company: 'פלוגה א', rasapNames: ['אלון חגי'] });
    expect(parseBlockTitle('רפואה')).toEqual({ company: 'רפואה', rasapNames: [] });
  });

  it('reads several names after one רס״פ, joined by a comma, slash, plus or ampersand, and a רס״פ after each dot', () => {
    expect(parseBlockTitle('מפקדה · רס״פ סלאח, יוסי / דני')).toEqual({ company: 'מפקדה', rasapNames: ['סלאח', 'יוסי', 'דני'] });
    expect(parseBlockTitle('מפקדה · רס״פ סלאח · רס״פ יוסי')).toEqual({ company: 'מפקדה', rasapNames: ['סלאח', 'יוסי'] });
    expect(parseBlockTitle('מפקדה · רס״פ סלאח + רס״פ יוסי')).toEqual({ company: 'מפקדה', rasapNames: ['סלאח', 'יוסי'] });
  });

  it('keeps a name that starts with a conjunction letter whole, and a name given twice once', () => {
    expect(parseBlockTitle('פלוגה ב · רס״פ ויקטור')).toEqual({ company: 'פלוגה ב', rasapNames: ['ויקטור'] });
    expect(parseBlockTitle('פלוגה ב · רס״פ דני, דני')).toEqual({ company: 'פלוגה ב', rasapNames: ['דני'] });
  });
});

describe('parseWorkbook', () => {
  const parsed = parseWorkbook(sampleWorkbook());

  it('finds the sheets by what they look like, and ignores the rest', () => {
    expect(parsed.companyTabs.map((t) => t.sheet)).toEqual(['פלוגה א']);
    expect(parsed.summary).toHaveLength(3);
    expect(parsed.rasapBlocks.map((b) => b.company)).toEqual(['פלוגה א', 'רפואה']);
  });

  it('reads the catalog with מצבה, and a blank מצבה as unknown', () => {
    expect(parsed.summary).toEqual([
      { name: 'ווסט לוחם', stock: 178 },
      { name: 'שולחן', stock: null },
      { name: "קסדה ב'", stock: 40 },
    ]);
  });

  it('reads a company tab: soldiers with their quantities, without the placeholder column or the total row', () => {
    const tab = parsed.companyTabs[0];
    expect(tab?.columns).toEqual(['ווסט לוחם', "קסדה ב'"]);
    expect(tab?.soldiers.map((s) => s.name)).toEqual(['אדיר אסולין', 'אביעד שורגי', 'דנה ללא מספר']);
    expect(tab?.soldiers[0]).toMatchObject({ personalNumber: '8505618', phone: '052-1', lines: [{ item: 'ווסט לוחם', quantity: 1 }, { item: "קסדה ב'", quantity: 2 }] });
    expect(tab?.soldiers[1]).toMatchObject({ personalNumber: '6073289', lines: [] });
    expect(tab?.soldiers[2]?.personalNumber).toBeNull();
  });

  it('reports a cell it cannot read, with where it is, instead of guessing', () => {
    expect(parsed.problems.some((p) => p.includes('פלוגה א') && p.includes('שורה 8') && p.includes('"x"'))).toBe(true);
  });

  it('reads each רס"פ block with its items, quantities and notes, skipping a zero', () => {
    const [a, rf] = parsed.rasapBlocks;
    expect(a).toMatchObject({ rasapNames: ['אלון חגי'], lines: [{ item: 'שולחן', quantity: 3, note: 'נלקח על ידי הסמל' }] });
    expect(rf).toMatchObject({ rasapNames: [], lines: [{ item: 'חוסם עורקים', quantity: 40 }, { item: 'תחבושת', quantity: 5 }] });
  });

  it('reads a workbook with nothing recognisable as empty', () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('x').addRow(['hello']);
    expect(parseWorkbook(wb)).toEqual({ summary: [], companyTabs: [], rasapBlocks: [], problems: [] });
  });
});
