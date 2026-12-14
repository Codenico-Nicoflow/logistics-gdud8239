import { repairSerialsByItem, whereabouts } from '../allocations/compute-on-hand';
import { Injectable } from '@nestjs/common';
import { storedQtyByItem } from '../ifsun/stored-qty';
import { PrismaService } from '../prisma/prisma.service';
import { ITEM_ORDER } from '../common/item-order';
import type { CompanyCode } from '../companies/company-code';
import { CompaniesService } from '../companies/companies.service';

export type SummaryRow = {
  itemName: string;
  itemId: string;
  issued: number;
  /** בנשקייה — entered by hand once a day. `null` until filled in for the date. */
  inArmory: number | null;
  total: number | null;
  authorized: number;
  /** מצבה − (מנופק + בנשקייה), or `null` when there is nothing to compare against. */
  gap: number | null;
};

export type MatrixRow = {
  itemId: string;
  itemName: string;
  category: string;
  /** The catalog's `מופיע במסכם` flag — lets a screen limit itself to the daily list. */
  inSummary: boolean;
  byCompany: Record<CompanyCode, number>;
  total: number;
  inArmory: number;
};

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly companies: CompaniesService,
  ) {}

  /**
   * The `מסכם` sheet, for a given date (defaults to today).
   *
   * `issued` is the sum of open signatures, so it cannot drift from the
   * signature data the way the hand-kept sheet did. `inArmory` (`בנשקייה`) is
   * entered by hand once a day — deliberately NOT derived from
   * `authorized - issued`, because that formula forces the gap to zero and
   * would hide exactly the discrepancy מסכם exists to find. Until בנשקייה is
   * filled in for the date it reports `null` rather than a number nobody
   * entered.
   *
   * Only items flagged `inSummary` are listed. The catalog also holds priced
   * gear and zero-stock spares that nobody counts daily, and including them
   * buried the figures that matter.
   */
  async summary(sessionDate?: string): Promise<SummaryRow[]> {
    const date = sessionDate ? new Date(sessionDate) : new Date();

    const [items, issuedRows, lines, storedByItem, repairSerials] = await Promise.all([
      this.prisma.item.findMany({
        where: { isActive: true, inSummary: true },
        orderBy: ITEM_ORDER,
      }),
      this.prisma.signature.groupBy({
        by: ['itemId'],
        where: { returnedAt: null },
        _sum: { quantity: true },
      }),
      this.prisma.dailySummaryLine.findMany({ where: { sessionDate: date } }),
      storedQtyByItem(this.prisma),
      repairSerialsByItem(this.prisma),
    ]);

    const issuedByItem = new Map(issuedRows.map((r) => [r.itemId, r._sum.quantity ?? 0]));
    const nashkiyaByItem = new Map(lines.map((l) => [l.itemId, l.nashkiyaQty]));

    return items.map((item) => {
      // Stored units are on the shelf, not out with a soldier (see ifsun/stored-qty.ts).
      const issued = (issuedByItem.get(item.id) ?? 0) - (storedByItem.get(item.id) ?? 0);
      const inArmory = nashkiyaByItem.get(item.id) ?? null;
      // מצבה here is what should physically be around: not what is away in ימ״ח or out for repair.
      const { onHandQty } = whereabouts(item, repairSerials);
      return {
        itemName: item.name,
        itemId: item.id,
        issued,
        inArmory,
        total: inArmory === null ? null : issued + inArmory,
        authorized: onHandQty,
        gap: inArmory === null ? null : onHandQty - (issued + inArmory),
      };
    });
  }

  /**
   * Open signatures grouped by item and the holder's company. `groupBy` cannot
   * reach through the relation to `soldier.company`, so this is one raw query.
   */
  private async issuedPerItemPerCompany(): Promise<
    { itemId: string; company: CompanyCode; qty: number }[]
  > {
    const rows = await this.prisma.$queryRaw<{ item_id: string; company: string; qty: bigint }[]>`
      SELECT sg.item_id, s.company AS company, SUM(sg.quantity)::bigint AS qty
      FROM signatures sg
      JOIN soldiers s ON s.id = sg.soldier_id
      WHERE sg.returned_at IS NULL
      GROUP BY sg.item_id, s.company
    `;
    return rows.map((r) => ({
      itemId: r.item_id,
      company: r.company,
      qty: Number(r.qty),
    }));
  }

  /** The `פלוגות` sheet: item x company counts of open signatures. */
  async companyMatrix(): Promise<MatrixRow[]> {
    const rows = await this.prisma.signature.groupBy({
      by: ['itemId'],
      where: { returnedAt: null },
      _sum: { quantity: true },
    });
    const totals = new Map(rows.map((r) => [r.itemId, r._sum.quantity ?? 0]));

    const perCompany = await this.issuedPerItemPerCompany();

    const items = await this.prisma.item.findMany({ where: { isActive: true, category: { not: 'KIT' } }, orderBy: ITEM_ORDER });
    // Every company, deactivated ones too: equipment a company still holds must not drop out of the totals.
    const codes = (await this.companies.list()).map((c) => c.code);
    const emptyByCompany = (): Record<CompanyCode, number> => Object.fromEntries(codes.map((c) => [c, 0]));
    const byItem = new Map<string, Record<CompanyCode, number>>();
    for (const r of perCompany) {
      const bucket = byItem.get(r.itemId) ?? emptyByCompany();
      bucket[r.company] = r.qty;
      byItem.set(r.itemId, bucket);
    }

    return items.map((item) => {
      const byCompany = byItem.get(item.id) ?? emptyByCompany();
      return {
        itemId: item.id,
        itemName: item.name,
        category: item.category,
        inSummary: item.inSummary,
        byCompany,
        total: codes.reduce((sum, c) => sum + (byCompany[c] ?? 0), 0),
        // Unissued stock, which is what the sheet's בנשקיה column means here.
        // The counted figure lives in the מסכם report, where it is entered.
        inArmory: Math.max(item.authorizedQty - (totals.get(item.id) ?? 0), 0),
      };
    });
  }
}
