import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type GridItem = { id: string; name: string; unitOfMeasure: string };

export type GridRow = {
  id: string;
  /** Code of his company: the "all" view mixes companies, so a row has to say which one he is in. */
  company: string;
  firstName: string;
  lastName: string;
  personalNumber: string | null;
  phone: string | null;
  isActive: boolean;
  isRasap: boolean;
  /** Quantity per item that has a column; an item he does not hold is simply absent. */
  cells: Record<string, number>;
  /** Quantity of what he holds that has no column, so the screen can still filter on it. */
  others: Record<string, number>;
  /** How many of the things he holds have no column (unit equipment), so a row never hides what he is responsible for. */
  hiddenKinds: number;
  /** His latest signed form, to open it for printing; null when nothing was ever signed for him. */
  latestFormId: string | null;
};

/** The soldiers-by-equipment table of one company (or of every company), and the רס"פים. Read-only: quantities change only on a signed form. */
@Injectable()
export class QmGridService {
  constructor(private readonly prisma: PrismaService) {}

  /** An empty `company` is the whole battalion: every company's soldiers in one table, the totals across all of them. */
  async grid(company: string) {
    if (company !== '') {
      const exists = await this.prisma.company.findFirst({ where: { code: company }, select: { code: true } });
      if (!exists) throw new NotFoundException('הפלוגה אינה קיימת');
    }
    const inCompany = company === '' ? {} : { company };

    const [soldiers, holdings, rasapRows, catalog, latestForms] = await Promise.all([
      this.prisma.soldier.findMany({
        // A soldier no longer active stays while he still holds something: his equipment is still out.
        where: { ...inCompany, OR: [{ isActive: true }, { qmHoldings: { some: {} } }] },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        select: { id: true, company: true, firstName: true, lastName: true, personalNumber: true, phone: true, isActive: true },
      }),
      this.prisma.qmHolding.findMany({ where: { soldier: inCompany }, select: { soldierId: true, itemId: true, quantity: true, item: { select: { name: true, unitOfMeasure: true } } } }),
      this.prisma.qmCompanyRasap.findMany({ where: inCompany, select: { soldierId: true } }),
      this.prisma.qmItem.findMany({
        where: { showInGrid: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, unitOfMeasure: true, isActive: true },
      }),
      this.prisma.qmForm.findMany({
        where: { soldier: inCompany },
        orderBy: { formNo: 'desc' },
        distinct: ['soldierId'],
        select: { id: true, soldierId: true },
      }),
    ]);
    const latestFormOf = new Map(latestForms.map((f) => [f.soldierId, f.id]));

    const rasapIds = new Set(rasapRows.map((r) => r.soldierId));
    const heldItemIds = new Set(holdings.map((h) => h.itemId));
    // A deactivated item keeps its column while someone in the company still holds it.
    const items: GridItem[] = catalog
      .filter((i) => i.isActive || heldItemIds.has(i.id))
      .map(({ id, name, unitOfMeasure }) => ({ id, name, unitOfMeasure }));
    const columns = new Set(items.map((i) => i.id));

    const heldBy = new Map<string, (typeof holdings)[number][]>();
    for (const h of holdings) heldBy.set(h.soldierId, [...(heldBy.get(h.soldierId) ?? []), h]);

    // What is held without a column (unit equipment): not a column of its own, but findable by the holders filter.
    const otherItems = new Map<string, GridItem>();
    const totals: Record<string, number> = {};
    const rows: GridRow[] = soldiers.map((s) => {
      const cells: Record<string, number> = {};
      const others: Record<string, number> = {};
      let hiddenKinds = 0;
      for (const h of heldBy.get(s.id) ?? []) {
        if (columns.has(h.itemId)) {
          cells[h.itemId] = h.quantity;
          totals[h.itemId] = (totals[h.itemId] ?? 0) + h.quantity;
        } else {
          hiddenKinds += 1;
          others[h.itemId] = h.quantity;
          otherItems.set(h.itemId, { id: h.itemId, name: h.item.name, unitOfMeasure: h.item.unitOfMeasure });
        }
      }
      return { ...s, isRasap: rasapIds.has(s.id), cells, others, hiddenKinds, latestFormId: latestFormOf.get(s.id) ?? null };
    });

    return {
      company,
      items,
      otherItems: [...otherItems.values()].sort((a, b) => a.name.localeCompare(b.name, 'he')),
      soldiers: rows,
      totals,
    };
  }

  /** Every active company with its רס"פים (a company may have several) and everything each of them holds. */
  async rasaps() {
    const [companies, rows] = await Promise.all([
      this.prisma.company.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { code: true, name: true } }),
      this.prisma.qmCompanyRasap.findMany({
        orderBy: [{ soldier: { firstName: 'asc' } }, { soldier: { lastName: 'asc' } }],
        include: { soldier: { select: { id: true, firstName: true, lastName: true, personalNumber: true, receiptNo: true } } },
      }),
    ]);
    const soldierIds = rows.map((r) => r.soldierId);

    const [holdings, forms] = await Promise.all([
      this.prisma.qmHolding.findMany({ where: { soldierId: { in: soldierIds } }, include: { item: { select: { name: true, unitOfMeasure: true } } } }),
      // Each רס"פ's latest form, for the note beside every line ("נלקח על ידי …").
      Promise.all(
        soldierIds.map((soldierId) =>
          this.prisma.qmForm.findFirst({
            where: { soldierId },
            orderBy: { formNo: 'desc' },
            select: { id: true, formNo: true, kind: true, receiptNo: true, signedAt: true, soldierId: true, lines: { select: { itemId: true, lineNotes: true } } },
          }),
        ),
      ),
    ]);
    const notes = new Map<string, string | null>();
    const latest = new Map<string, NonNullable<(typeof forms)[number]>>();
    for (const f of forms) {
      if (!f) continue;
      latest.set(f.soldierId, f);
      for (const l of f.lines) notes.set(`${f.soldierId}|${l.itemId}`, l.lineNotes);
    }

    return companies.map((c) => {
      const rasaps = rows
        .filter((r) => r.company === c.code)
        .map((r) => {
          const held = holdings
            .filter((h) => h.soldierId === r.soldierId)
            .map((h) => ({
              itemId: h.itemId,
              itemName: h.item.name,
              unitOfMeasure: h.item.unitOfMeasure,
              quantity: h.quantity,
              lineNotes: notes.get(`${r.soldierId}|${h.itemId}`) ?? null,
            }))
            .sort((a, b) => a.itemName.localeCompare(b.itemName, 'he'));
          const form = latest.get(r.soldierId);
          const { receiptNo: soldierReceipt, ...soldier } = r.soldier;
          return {
            soldier,
            /** The number on his latest form, else the one on his armory note, so it is at hand without opening anything. */
            receiptNo: form?.receiptNo ?? soldierReceipt ?? null,
            latestForm: form ? { id: form.id, formNo: form.formNo, kind: form.kind, signedAt: form.signedAt } : null,
            holdings: held,
            totalUnits: held.reduce((sum, h) => sum + h.quantity, 0),
          };
        });
      return { company: c.code, companyName: c.name, rasaps, totalUnits: rasaps.reduce((sum, r) => sum + r.totalUnits, 0) };
    });
  }

  /** Names one more רס"פ for the company. Already one: nothing changes. */
  async addRasap(company: string, soldierId: string) {
    const exists = await this.prisma.company.findFirst({ where: { code: company }, select: { isActive: true } });
    if (!exists) throw new NotFoundException('הפלוגה אינה קיימת');
    if (!exists.isActive) throw new BadRequestException('פלוגה לא חוקית');
    const soldier = await this.prisma.soldier.findUnique({ where: { id: soldierId }, select: { company: true, isActive: true } });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    if (soldier.company !== company) throw new BadRequestException('הרס"פ חייב להיות חייל של אותה פלוגה');
    if (!soldier.isActive) throw new BadRequestException('החייל אינו פעיל');

    const already = await this.prisma.qmCompanyRasap.findFirst({ where: { company, soldierId }, select: { id: true } });
    if (!already) await this.prisma.qmCompanyRasap.create({ data: { company, soldierId } });
    return { company, soldierId };
  }

  /** Takes him off the company's list. His equipment stays on his name until it is returned on a form. */
  async removeRasap(company: string, soldierId: string) {
    const exists = await this.prisma.company.findFirst({ where: { code: company }, select: { code: true } });
    if (!exists) throw new NotFoundException('הפלוגה אינה קיימת');
    await this.prisma.qmCompanyRasap.deleteMany({ where: { company, soldierId } });
    return { company, soldierId };
  }
}
