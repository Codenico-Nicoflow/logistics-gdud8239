import { Injectable, NotFoundException } from '@nestjs/common';
import { ITEM_ORDER } from '../common/item-order';
import { PrismaService } from '../prisma/prisma.service';
import { CompaniesService } from '../companies/companies.service';
import type { CombinedOpenHoldings, OpenHoldingLine, OpenHoldingSoldier, OpenHoldingsReport, OpenHoldingsWorld, OpenHoldingTotal } from './open-holdings.types';

type Person = { id: string; firstName: string; lastName: string; personalNumber: string | null; company: string; isActive: boolean };
/** What one soldier holds, before it is turned into lines. */
type Raw = { person: Person; lines: OpenHoldingLine[] };

/** Narrows to a company and/or chosen soldiers. A chosen soldier still shows everything he holds: only people are filtered, never lines. */
function soldierFilter(company: string, soldierIds?: string[]): { soldier?: { company?: string; id?: { in: string[] } } } {
  const soldier = { ...(company ? { company } : {}), ...(soldierIds ? { id: { in: soldierIds } } : {}) };
  return Object.keys(soldier).length > 0 ? { soldier } : {};
}

/**
 * What is still signed, per company and soldier, for each world. Live state only: an open signature (armory) or a
 * holding (אפסנאות) is exactly "not returned yet", so there is nothing to compare against and no date to pick. Read-only.
 * The two worlds read separate tables and never meet in one query; they only share the shape the screen and files draw.
 */
@Injectable()
export class OpenHoldingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly companies: CompaniesService,
  ) {}

  report(world: OpenHoldingsWorld, company: string, soldierIds?: string[]): Promise<OpenHoldingsReport> {
    return world === 'armory' ? this.armory(company, soldierIds) : this.quartermaster(company, soldierIds);
  }

  /** Both worlds for the same people, as two separate reads: nothing from אפסנאות is joined into an armory query. */
  async both(company: string, soldierIds?: string[]): Promise<CombinedOpenHoldings> {
    const [armory, quartermaster] = await Promise.all([this.armory(company, soldierIds), this.quartermaster(company, soldierIds)]);
    return { armory, quartermaster };
  }

  async armory(company: string, soldierIds?: string[]): Promise<OpenHoldingsReport> {
    const rows = await this.companyRows(company);
    const [signatures, itemOrder] = await Promise.all([
      this.prisma.signature.findMany({
        // A soldier released while still holding is kept on purpose: he is exactly who gets forgotten.
        where: { returnedAt: null, ...soldierFilter(company, soldierIds) },
        select: {
          itemId: true,
          quantity: true,
          item: { select: { name: true } },
          itemInstance: { select: { serial: true } },
          ifsunRecords: { where: { status: 'STORED' }, select: { quantity: true } },
          soldier: { select: { id: true, firstName: true, lastName: true, personalNumber: true, company: true, isActive: true } },
        },
      }),
      this.prisma.item.findMany({ orderBy: ITEM_ORDER, select: { id: true } }),
    ]);
    const rank = new Map(itemOrder.map((it, i) => [it.id, i]));

    const bySoldier = new Map<string, Raw>();
    for (const s of signatures) {
      const stored = Math.min(s.quantity, s.ifsunRecords.reduce((n, r) => n + r.quantity, 0));
      const raw = bySoldier.get(s.soldier.id) ?? { person: s.soldier, lines: [] };
      // One open signature per מסד, and the database allows one per soldier for a bulk item: a line each, nothing to merge.
      raw.lines.push({ itemId: s.itemId, item: s.item.name, serial: s.itemInstance?.serial ?? null, outstanding: s.quantity - stored, stored });
      bySoldier.set(s.soldier.id, raw);
    }
    return this.assemble('armory', company, soldierIds !== undefined, rows, [...bySoldier.values()], (id) => rank.get(id) ?? Number.MAX_SAFE_INTEGER);
  }

  async quartermaster(company: string, soldierIds?: string[]): Promise<OpenHoldingsReport> {
    const rows = await this.companyRows(company);
    const [holdings, items] = await Promise.all([
      this.prisma.qmHolding.findMany({
        where: { quantity: { gt: 0 }, ...soldierFilter(company, soldierIds) },
        select: {
          itemId: true,
          quantity: true,
          item: { select: { name: true } },
          soldier: { select: { id: true, firstName: true, lastName: true, personalNumber: true, company: true, isActive: true } },
        },
      }),
      this.prisma.qmItem.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true } }),
    ]);
    const rank = new Map(items.map((it, i) => [it.id, i]));

    const bySoldier = new Map<string, Raw>();
    for (const h of holdings) {
      const raw = bySoldier.get(h.soldier.id) ?? { person: h.soldier, lines: [] };
      // אפסנאות has no אפסון: everything held is out.
      raw.lines.push({ itemId: h.itemId, item: h.item.name, serial: null, outstanding: h.quantity, stored: 0 });
      bySoldier.set(h.soldier.id, raw);
    }
    return this.assemble('quartermaster', company, soldierIds !== undefined, rows, [...bySoldier.values()], (id) => rank.get(id) ?? Number.MAX_SAFE_INTEGER);
  }

  /** The companies to draw, and a clear 404 for a code that does not exist rather than an empty report. */
  private async companyRows(company: string): Promise<{ code: string; name: string }[]> {
    const all = (await this.companies.list()).map((c) => ({ code: c.code, name: c.name }));
    if (company && !all.some((c) => c.code === company)) throw new NotFoundException('הפלוגה אינה קיימת');
    return all;
  }

  private assemble(
    world: OpenHoldingsWorld,
    company: string,
    onlySelected: boolean,
    companies: { code: string; name: string }[],
    raws: Raw[],
    rankOf: (itemId: string) => number,
  ): OpenHoldingsReport {
    const companyRank = new Map(companies.map((c, i) => [c.code, i]));
    const totals = new Map<string, OpenHoldingTotal>();

    const soldiers: OpenHoldingSoldier[] = raws.map(({ person, lines }) => {
      lines.sort((a, b) => rankOf(a.itemId) - rankOf(b.itemId) || (a.serial ?? '').localeCompare(b.serial ?? ''));
      for (const l of lines) {
        const t = totals.get(l.itemId) ?? { itemId: l.itemId, item: l.item, outstanding: 0, stored: 0, byCompany: {} };
        const cell = t.byCompany[person.company] ?? { outstanding: 0, stored: 0 };
        cell.outstanding += l.outstanding;
        cell.stored += l.stored;
        t.byCompany[person.company] = cell;
        t.outstanding += l.outstanding;
        t.stored += l.stored;
        totals.set(l.itemId, t);
      }
      return {
        id: person.id,
        name: `${person.firstName} ${person.lastName}`,
        personalNumber: person.personalNumber,
        company: person.company,
        isActive: person.isActive,
        outstanding: lines.reduce((n, l) => n + l.outstanding, 0),
        stored: lines.reduce((n, l) => n + l.stored, 0),
        lines,
      };
    });
    soldiers.sort(
      (a, b) =>
        (companyRank.get(a.company) ?? Number.MAX_SAFE_INTEGER) - (companyRank.get(b.company) ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name, 'he'),
    );

    return {
      world,
      company,
      onlySelected,
      companies,
      generatedAt: new Date().toISOString(),
      totals: [...totals.values()].sort((a, b) => rankOf(a.itemId) - rankOf(b.itemId)),
      soldiers,
    };
  }
}
