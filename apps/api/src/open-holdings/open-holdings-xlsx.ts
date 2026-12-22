import ExcelJS from 'exceljs';
import { addBandRow, addBodyRow, addHeaderRow, addKpiRow, addTitleBlock, addTotalsRow, createSheet, finalizeSheet, mono, pill } from '../excel/excel-theme';
import { WORLD_LABEL, companiesWithHoldings, stampOf } from './open-holdings-labels';
import type { CombinedOpenHoldings, OpenHoldingsReport } from './open-holdings.types';

/**
 * The same figures as the screen, for sorting and filtering: one sheet of totals by item and company, one row per
 * thing a soldier is still signed for. The two worlds share a workbook only in the combined export, on sheets of their own.
 */
export async function buildOpenHoldingsXlsx(report: OpenHoldingsReport, unitName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.company = unitName;
  addWorldSheets(wb, report, '');
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Both worlds in one workbook for the file that carries both: a summary and a detail sheet each, named by world. */
export async function buildBothWorldsXlsx(both: CombinedOpenHoldings, unitName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.company = unitName;
  addWorldSheets(wb, both.armory, ` ${WORLD_LABEL.armory}`);
  addWorldSheets(wb, both.quartermaster, ` ${WORLD_LABEL.quartermaster}`);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** `suffix` keeps sheet names unique when two worlds share a workbook. */
function addWorldSheets(wb: ExcelJS.Workbook, report: OpenHoldingsReport, suffix: string): void {
  const companies = companiesWithHoldings(report);
  const name = (code: string): string => report.companies.find((c) => c.code === code)?.name ?? code;
  const world = WORLD_LABEL[report.world];
  const subtitle = `${report.company ? `פלוגה ${name(report.company)}` : 'כל הפלוגות'}${report.onlySelected ? ' · חיילים שנבחרו' : ''} · הופק ${stampOf(report.generatedAt)}`;

  const outstanding = report.soldiers.reduce((n, s) => n + s.outstanding, 0);
  const stored = report.soldiers.reduce((n, s) => n + s.stored, 0);
  const released = report.soldiers.filter((s) => !s.isActive).length;

  // Totals: item × company, outstanding only, with the stored units in a column of their own.
  const cols = 1 + companies.length + 2;
  const sum = createSheet(wb, `סיכום${suffix}`, [30, ...companies.map(() => 14), 14, 14]);
  addTitleBlock(sum, cols, `להחזרה · ${world}`, subtitle);
  addKpiRow(sum, cols, [
    { label: 'חתום ולא הוחזר', value: outstanding, tone: 'oxide' },
    { label: 'באפסון', value: stored, tone: 'brass' },
    { label: 'חיילים', value: report.soldiers.length, tone: 'field' },
    { label: 'משוחררים שעדיין חתומים', value: released, tone: 'oxide' },
  ]);
  const head = addHeaderRow(sum, ['פריט', ...companies.map((c) => c.name), 'סה״כ חתום', 'באפסון']);
  report.totals.forEach((t, i) => {
    addBodyRow(sum, [t.item, ...companies.map((c) => t.byCompany[c.code]?.outstanding ?? 0), t.outstanding, t.stored], i, [...Array(cols - 1).keys()].map((k) => k + 2));
  });
  addTotalsRow(sum, ['סה״כ', ...companies.map((c) => report.totals.reduce((n, t) => n + (t.byCompany[c.code]?.outstanding ?? 0), 0)), outstanding, stored], [...Array(cols - 1).keys()].map((k) => k + 2));
  finalizeSheet(sum, head, cols, `להחזרה · ${world}`);

  // Detail: one row per מסד, or per item for what has no serial. The soldier is repeated on each row so the sheet filters.
  const detail = createSheet(wb, `פירוט${suffix}`, [16, 24, 14, 26, 18, 10, 10, 14]);
  addTitleBlock(detail, 8, `להחזרה · ${world} · פירוט`, subtitle);
  const dHead = addHeaderRow(detail, ['פלוגה', 'חייל', 'מ.א.', 'פריט', 'מסד', 'כמות', 'באפסון', 'סטטוס']);
  let i = 0;
  for (const c of companies) {
    const mine = report.soldiers.filter((s) => s.company === c.code);
    addBandRow(detail, 8, `${c.name} · ${mine.length} חיילים`);
    // Released soldiers last within the company: the ones nobody is looking at.
    for (const s of [...mine.filter((m) => m.isActive), ...mine.filter((m) => !m.isActive)]) {
      for (const l of s.lines) {
        const row = addBodyRow(detail, [c.name, s.name, s.personalNumber ?? '', l.item, l.serial ?? '', l.outstanding, l.stored, s.isActive ? 'פעיל' : 'משוחרר'], i++, [6, 7, 8]);
        if (l.serial) mono(row.getCell(5));
        if (!s.isActive) pill(row.getCell(8), 'oxide');
        if (l.stored > 0) pill(row.getCell(7), 'brass');
      }
    }
  }
  finalizeSheet(detail, dHead, 8, `להחזרה · ${world}`);
}
