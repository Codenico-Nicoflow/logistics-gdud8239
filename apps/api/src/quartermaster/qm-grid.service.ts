import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type GridItem = { id: string; name: string; unitOfMeasure: string };

export type GridRow = {
  id: string;
  firstName: string;
  lastName: string;
  personalNumber: string | null;
  phone: string | null;
  isActive: boolean;
  isRasap: boolean;
  /** Quantity per item that has a column; an item he does not hold is simply absent. */
  cells: Record<string, number>;
  /** How many of the things he holds have no column (unit equipment), so a row never hides what he is responsible for. */
  hiddenKinds: number;
};

/** The soldiers-by-equipment table of one company, and the רס"פים. Read-only: quantities change only on a signed form. */
@Injectable()
export class QmGridService {
  constructor(private readonly prisma: PrismaService) {}

  async grid(company: string) {
    const exists = await this.prisma.company.findFirst({ where: { code: company }, select: { code: true } });
    if (!exists) throw new NotFoundException('הפלוגה אינה קיימת');

    const [soldiers, holdings, rasap, catalog] = await Promise.all([
      this.prisma.soldier.findMany({
        // A soldier no longer active stays while he still holds something: his equipment is still out.
        where: { company, OR: [{ isActive: true }, { qmHoldings: { some: {} } }] },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        select: { id: true, firstName: true, lastName: true, personalNumber: true, phone: true, isActive: true },
      }),
      this.prisma.qmHolding.findMany({ where: { soldier: { company } }, select: { soldierId: true, itemId: true, quantity: true } }),
      this.prisma.qmCompanyRasap.findFirst({ where: { company }, select: { soldierId: true } }),
      this.prisma.qmItem.findMany({
        where: { showInGrid: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, unitOfMeasure: true, isActive: true },
      }),
    ]);

    const heldItemIds = new Set(holdings.map((h) => h.itemId));
    // A deactivated item keeps its column while someone in the company still holds it.
    const items: GridItem[] = catalog
      .filter((i) => i.isActive || heldItemIds.has(i.id))
      .map(({ id, name, unitOfMeasure }) => ({ id, name, unitOfMeasure }));
    const columns = new Set(items.map((i) => i.id));

    const heldBy = new Map<string, { itemId: string; quantity: number }[]>();
    for (const h of holdings) heldBy.set(h.soldierId, [...(heldBy.get(h.soldierId) ?? []), h]);

    const totals: Record<string, number> = {};
    const rows: GridRow[] = soldiers.map((s) => {
      const cells: Record<string, number> = {};
      let hiddenKinds = 0;
      for (const h of heldBy.get(s.id) ?? []) {
        if (columns.has(h.itemId)) {
          cells[h.itemId] = h.quantity;
          totals[h.itemId] = (totals[h.itemId] ?? 0) + h.quantity;
        } else {
          hiddenKinds += 1;
        }
      }
      return { ...s, isRasap: rasap?.soldierId === s.id, cells, hiddenKinds };
    });

    return { company, items, soldiers: rows, totals };
  }

  /** Every active company with its רס"פ, if one is named, and everything that רס"פ holds. */
  async rasaps() {
    const [companies, rows] = await Promise.all([
      this.prisma.company.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { code: true, name: true } }),
      this.prisma.qmCompanyRasap.findMany({
        include: { soldier: { select: { id: true, firstName: true, lastName: true, personalNumber: true } } },
      }),
    ]);
    const byCompany = new Map(rows.map((r) => [r.company, r.soldier]));
    const soldierIds = rows.map((r) => r.soldierId);

    const [holdings, forms] = await Promise.all([
      this.prisma.qmHolding.findMany({ where: { soldierId: { in: soldierIds } }, include: { item: { select: { name: true, unitOfMeasure: true } } } }),
      // Each רס"פ's latest form, for the note beside every line ("נלקח על ידי …").
      Promise.all(
        soldierIds.map((soldierId) =>
          this.prisma.qmForm.findFirst({ where: { soldierId }, orderBy: { formNo: 'desc' }, select: { soldierId: true, lines: { select: { itemId: true, lineNotes: true } } } }),
        ),
      ),
    ]);
    const notes = new Map<string, string | null>();
    for (const f of forms) for (const l of f?.lines ?? []) notes.set(`${f?.soldierId}|${l.itemId}`, l.lineNotes);

    return companies.map((c) => {
      const soldier = byCompany.get(c.code) ?? null;
      const held = soldier
        ? holdings
            .filter((h) => h.soldierId === soldier.id)
            .map((h) => ({
              itemId: h.itemId,
              itemName: h.item.name,
              unitOfMeasure: h.item.unitOfMeasure,
              quantity: h.quantity,
              lineNotes: notes.get(`${soldier.id}|${h.itemId}`) ?? null,
            }))
            .sort((a, b) => a.itemName.localeCompare(b.itemName, 'he'))
        : [];
      return {
        company: c.code,
        companyName: c.name,
        rasap: soldier,
        holdings: held,
        totalUnits: held.reduce((sum, h) => sum + h.quantity, 0),
      };
    });
  }

  async setRasap(company: string, soldierId: string | null) {
    const exists = await this.prisma.company.findFirst({ where: { code: company }, select: { isActive: true } });
    if (!exists) throw new NotFoundException('הפלוגה אינה קיימת');

    if (soldierId === null) {
      await this.prisma.qmCompanyRasap.deleteMany({ where: { company } });
      return { company, soldierId: null };
    }
    if (!exists.isActive) throw new BadRequestException('פלוגה לא חוקית');
    const soldier = await this.prisma.soldier.findUnique({ where: { id: soldierId }, select: { company: true, isActive: true } });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    if (soldier.company !== company) throw new BadRequestException('הרס"פ חייב להיות חייל של אותה פלוגה');
    if (!soldier.isActive) throw new BadRequestException('החייל אינו פעיל');

    const { count } = await this.prisma.qmCompanyRasap.updateMany({ where: { company }, data: { soldierId } });
    if (count === 0) await this.prisma.qmCompanyRasap.create({ data: { company, soldierId } });
    return { company, soldierId };
  }
}
