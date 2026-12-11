import { withoutSystemNote } from '../common/system-notes';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import type { Writable } from 'node:stream';
import { PrismaService } from '../prisma/prisma.service';
import { BattalionService } from '../battalion/battalion.service';
import { CompaniesService } from '../companies/companies.service';
import type { QueryMovementsDto } from './dto/query-movements.dto';
import type { Paginated } from '../common/pagination.dto';
import {
  addBandRow,
  addBodyRow,
  addHeaderRow,
  addKpiRow,
  addTitleBlock,
  addTotalsRow,
  createSheet,
  finalizeSheet,
  generatedAtLabel,
  mono,
  pill,
} from '../excel/excel-theme';

const ACTION_HE: Record<string, string> = { ISSUE: 'ניפוק', RETURN: 'זיכוי', STORE: 'אופסן', COLLECT: 'נלקח מאפסון' };

/**
 * One row of `דוח תנועות`, flattened for display and export.
 *
 * `action` and `company` carry the enum key, not a Hebrew label: the UI holds a
 * single translation table (`he.ts`) so wording is changed in one place rather
 * than in every service.
 */
export type MovementRow = {
  id: string;
  action: string;
  occurredAt: Date;
  soldierName: string;
  company: string | null;
  itemName: string;
  serial: string | null;
  quantity: number;
  receiptNo: string | null;
  performedBy: string;
  notes: string | null;
};

/**
 * Read-only access to the audit log. There is deliberately no create, update or
 * delete here: rows are written only inside the transaction that performs the
 * underlying action, and the database rejects UPDATE and DELETE outright.
 */
const MOVEMENTS_SHEET = 'דוח תנועות יומי';
const MOVEMENT_WIDTHS = [11, 11, 24, 11, 22, 16, 9, 20];
/** The title block and figures above the table header, which is where a streamed sheet freezes. */
const HEADER_ROW = 7;
const EXPORT_PAGE = 1000;

@Injectable()
export class MovementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly companies: CompaniesService,
    private readonly battalion: BattalionService,
  ) {}

  /**
   * Only צל"מ items: anything serialized, and everything that is not a bulk
   * accessory. Bulk accessories with no מסד (מחסניות, מק פורק, רצועה…) go out
   * with nearly every handover and only add noise to a report about what
   * actually happened. They stay in the audit log itself; this report just
   * never lists them. Rows whose item no longer exists are kept.
   */
  private readonly TRACKED_ONLY: Prisma.MovementWhereInput = {
    OR: [{ itemId: null }, { item: { OR: [{ isSerialized: true }, { category: { not: 'ACCESSORY' } }] } }],
  };

  private buildWhere(query: QueryMovementsDto): Prisma.MovementWhereInput {
    return {
      AND: [this.TRACKED_ONLY],
      ...(query.action ? { action: query.action } : {}),
      ...(query.company ? { companySnapshot: query.company } : {}),
      ...(query.soldierId ? { soldierId: query.soldierId } : {}),
      ...(query.itemId ? { itemId: query.itemId } : {}),
      ...(query.performedByUserId ? { performedByUserId: query.performedByUserId } : {}),
      ...(query.from || query.to
        ? {
            occurredAt: {
              ...(query.from ? { gte: query.from } : {}),
              ...(query.to ? { lte: query.to } : {}),
            },
          }
        : {}),
      ...(query.q
        ? {
            OR: [
              { soldierNameSnapshot: { contains: query.q, mode: 'insensitive' } },
              { itemNameSnapshot: { contains: query.q, mode: 'insensitive' } },
              { serialSnapshot: { contains: query.q, mode: 'insensitive' } },
              { performedByNameSnapshot: { contains: query.q, mode: 'insensitive' } },
              { receiptNo: { contains: query.q } },
            ],
          }
        : {}),
    };
  }

  async findAll(query: QueryMovementsDto): Promise<Paginated<MovementRow>> {
    const where = this.buildWhere(query);
    const [rows, total] = await Promise.all([
      this.prisma.movement.findMany({
        where,
        include: { item: { select: { name: true, category: true, isSerialized: true } } },
        orderBy: { occurredAt: 'desc' },
        skip: query.skip ?? 0,
        take: query.take ?? 100,
      }),
      this.prisma.movement.count({ where }),
    ]);

    return { rows: rows.map((m) => this.toRow(m)), total };
  }

  /** Same filters, no pagination, a page at a time and newest first, so a long history is never held in memory at once. */
  private async *rowsForExport(query: QueryMovementsDto): AsyncGenerator<MovementRow> {
    const where = this.buildWhere(query);
    let cursor: string | undefined;
    for (;;) {
      const page = await this.prisma.movement.findMany({
        where,
        include: { item: { select: { name: true, category: true, isSerialized: true } } },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: EXPORT_PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const movement of page) yield this.toRow(movement);
      if (page.length < EXPORT_PAGE) return;
      cursor = page[page.length - 1]?.id;
    }
  }

  /**
   * דוח תנועות יומי as a downloadable sheet — the same filters (and the same
   * צל"מ-only rule) the screen uses, one row per movement, grouped visually by
   * day with a band row rather than a separate sheet per day — simpler to scan
   * and to re-filter in Excel than N sheets would be.
   *
   * Written straight to `output` as it is read: the log only grows, and building
   * the whole file in memory first would eventually run the server out of it.
   */
  async exportDaily(query: QueryMovementsDto, output: Writable): Promise<void> {
    const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true, useSharedStrings: false });
    wb.creator = 'מערכת לוגיסטיקה';
    wb.created = new Date();
    // The streaming workbook is used through the same helpers; they only need these members.
    const book = wb as unknown as ExcelJS.Workbook;
    book.company = (await this.battalion.unit()).name;
    // A streamed sheet writes its view first, so the frozen header is declared up front.
    const ws = book.addWorksheet(MOVEMENTS_SHEET, {
      views: [{ state: 'frozen', ySplit: HEADER_ROW, rightToLeft: true, showGridLines: false }],
      properties: { defaultRowHeight: 20 },
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    ws.columns = MOVEMENT_WIDTHS.map((width) => ({ width }));
    await this.writeMovements(ws, query, (row) => row.commit(), true);
    await wb.commit();
  }

  /** Adds the styled תנועות sheet to the full workbook. */
  async addMovementsSheet(wb: ExcelJS.Workbook, query: QueryMovementsDto): Promise<void> {
    await this.writeMovements(createSheet(wb, MOVEMENTS_SHEET, MOVEMENT_WIDTHS), query, () => undefined);
  }

  /** The sheet itself, shared by both. `done` is called for each finished row, which a streamed sheet releases there. */
  private async writeMovements(ws: ExcelJS.Worksheet, query: QueryMovementsDto, done: (row: ExcelJS.Row) => void, streamed = false): Promise<void> {
    const where = this.buildWhere(query);
    const [total, issued, returned, soldiers, quantity, companyNames] = await Promise.all([
      this.prisma.movement.count({ where }),
      this.prisma.movement.count({ where: { AND: [where, { action: 'ISSUE' }] } }),
      this.prisma.movement.count({ where: { AND: [where, { action: 'RETURN' }] } }),
      this.prisma.movement.groupBy({ by: ['soldierNameSnapshot'], where }),
      this.prisma.movement.aggregate({ where, _sum: { quantity: true } }),
      this.companies.nameByCode(),
    ]);

    const COLS = MOVEMENT_WIDTHS.length;
    const range = [
      query.from ? `מ-${query.from.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' })}` : null,
      query.to ? `עד ${query.to.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' })}` : null,
    ]
      .filter((s): s is string => s !== null)
      .join(' ');
    addTitleBlock(ws, COLS, 'דוח תנועות', [range || 'כל התאריכים', `הופק ${generatedAtLabel()}`].join('   ·   '));
    addKpiRow(ws, COLS, [
      { label: 'תנועות', value: total, tone: 'graphite' },
      { label: 'ניפוקים', value: issued, tone: 'field' },
      { label: 'זיכויים', value: returned, tone: 'sky' },
      { label: 'חיילים', value: soldiers.length, tone: 'brass' },
    ]);
    const header = addHeaderRow(ws, ['שעה', 'פעולה', 'שם החייל', 'פלוגה', 'צל"מ', 'מסד', 'כמות', 'בוצע ע"י']);

    let index = 0;
    // Israel-local day, not the UTC date `occurredAt` is stored in — the server runs in UTC, so anything after
    // ~22:00 local would otherwise land under the wrong, earlier day.
    const dayOf = (row: MovementRow): string => row.occurredAt.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    const writeDay = (day: string, rows: MovementRow[]): void => {
      const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
      const dayIssued = rows.filter((r) => r.action === 'ISSUE').length;
      const label = new Date(y, m - 1, d).toLocaleDateString('he-IL', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
      done(addBandRow(ws, COLS, `${label}   ·   ${rows.length} תנועות (${dayIssued} ניפוק, ${rows.length - dayIssued} זיכוי)`));
      for (const movement of rows) {
        // Excel renders a Date cell's UTC wall-clock value as-is, with no timezone conversion of its own — written as
        // text here (Israel local time) rather than a Date + numFmt, so it isn't silently shown 2–3 hours early.
        const time = movement.occurredAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
        const row = addBodyRow(
          ws,
          [
            time,
            ACTION_HE[movement.action] ?? movement.action,
            movement.soldierName,
            movement.company ? companyNames.get(movement.company) ?? movement.company : '',
            movement.itemName,
            movement.serial ?? '',
            movement.quantity,
            movement.performedBy,
          ],
          index++,
          [1, 2, 4, 6, 7],
        );
        pill(row.getCell(2), movement.action === 'ISSUE' ? 'field' : 'sky');
        if (movement.serial) mono(row.getCell(6));
        row.getCell(3).font = { name: 'Arial', size: 10.5, bold: true };
        done(row);
      }
    };

    let day: string | null = null;
    let buffered: MovementRow[] = [];
    for await (const movement of this.rowsForExport(query)) {
      const next = dayOf(movement);
      if (day !== null && next !== day) {
        writeDay(day, buffered);
        buffered = [];
      }
      day = next;
      buffered.push(movement);
    }
    if (day !== null) writeDay(day, buffered);

    addTotalsRow(ws, ['סה"כ', `${total}`, '', '', '', '', quantity._sum.quantity ?? 0, ''], [2, 7]);
    finalizeSheet(ws, header, COLS, 'דוח תנועות', { streamed });
  }

  private toRow(m: {
    id: string;
    action: string;
    occurredAt: Date;
    soldierNameSnapshot: string;
    companySnapshot: string | null;
    itemNameSnapshot: string;
    serialSnapshot: string | null;
    quantity: number;
    receiptNo: string | null;
    performedByNameSnapshot: string;
    notes: string | null;
    item: { name: string; category: string; isSerialized: boolean } | null;
  }): MovementRow {
    return {
      id: m.id,
      action: m.action,
      occurredAt: m.occurredAt,
      soldierName: m.soldierNameSnapshot,
      company: m.companySnapshot,
      // Returns written by a form edit before the fix carry an empty snapshot; the item itself still names them.
      itemName: m.itemNameSnapshot || m.item?.name || '',
      serial: m.serialSnapshot,
      quantity: m.quantity,
      receiptNo: m.receiptNo,
      performedBy: m.performedByNameSnapshot,
      // Older edit rows carry the system's "replaces form N" sentence; it is not shown.
      notes: withoutSystemNote(m.notes),
    };
  }
}
