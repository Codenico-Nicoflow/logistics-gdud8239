import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { SaveQmCountDto } from './dto/qm-count.dto';
import { gapOf } from './stock';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * The מסכם and the ספירה. The summary is the sheet's: per item, מצבה, what each company holds, what is left on the
 * shelf, and the last count. A count records what was found on the shelf next to what the books said at that moment,
 * and never moves the stock: a gap is put right with a קליטה or a גריעה, so every correction has its own reason.
 */
@Injectable()
export class QmCountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async summary() {
    const [items, companies, holdings, lastLines] = await Promise.all([
      this.prisma.qmItem.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      this.prisma.company.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { code: true, name: true } }),
      this.prisma.qmHolding.findMany({ select: { itemId: true, quantity: true, soldier: { select: { company: true } } } }),
      this.prisma.qmCountLine.findMany({
        orderBy: { count: { countedAt: 'desc' } },
        select: { itemId: true, counted: true, gap: true, countId: true, count: { select: { countedAt: true } } },
      }),
    ]);

    const byItem = new Map<string, Record<string, number>>();
    for (const h of holdings) {
      const row = byItem.get(h.itemId) ?? {};
      row[h.soldier.company] = (row[h.soldier.company] ?? 0) + h.quantity;
      byItem.set(h.itemId, row);
    }
    const last = new Map<string, { countId: string; countedAt: Date; counted: number; gap: number }>();
    for (const l of lastLines) if (!last.has(l.itemId)) last.set(l.itemId, { countId: l.countId, countedAt: l.count.countedAt, counted: l.counted, gap: l.gap });

    const rows = items
      .map((i) => {
        const byCompany = byItem.get(i.id) ?? {};
        const heldQty = Object.values(byCompany).reduce((a, b) => a + b, 0);
        return {
          itemId: i.id,
          name: i.name,
          unitOfMeasure: i.unitOfMeasure,
          isActive: i.isActive,
          stockQty: i.stockQty,
          heldQty,
          availableQty: i.stockQty - heldQty,
          byCompany,
          last: last.get(i.id) ?? null,
        };
      })
      // An item that is switched off and has nothing left anywhere is only history.
      .filter((r) => r.isActive || r.stockQty > 0 || r.heldQty > 0);
    return { companies, rows };
  }

  async save(dto: SaveQmCountDto, actor: AuthUser) {
    const ids = dto.lines.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('אותו פריט מופיע בספירה יותר מפעם אחת');

    const saved = await this.prisma.$transaction(async (tx) => {
      const items = await tx.qmItem.findMany({ where: { id: { in: ids } } });
      if (items.length !== ids.length) throw new NotFoundException('אחד הפריטים אינו קיים');
      const byId = new Map(items.map((i) => [i.id, i]));
      const held = await tx.qmHolding.groupBy({ by: ['itemId'], where: { itemId: { in: ids } }, _sum: { quantity: true } });
      const heldBy = new Map(held.map((h) => [h.itemId, h._sum.quantity ?? 0]));

      const count = await tx.qmCount.create({
        data: { countedByUserId: actor.id, countedByName: actor.displayName, notes: dto.notes?.trim() || null },
      });
      for (const line of dto.lines) {
        const item = byId.get(line.itemId);
        if (!item) continue;
        const heldSnapshot = heldBy.get(item.id) ?? 0;
        await tx.qmCountLine.create({
          data: {
            countId: count.id,
            itemId: item.id,
            itemNameSnapshot: item.name,
            stockSnapshot: item.stockQty,
            heldSnapshot,
            counted: line.counted,
            gap: gapOf(line.counted, heldSnapshot, item.stockQty),
            note: line.note?.trim() || null,
          },
        });
      }
      return tx.qmCount.findUniqueOrThrow({ where: { id: count.id }, include: { lines: { orderBy: { itemNameSnapshot: 'asc' } } } });
    });
    await this.announceMissing(saved.lines, actor);
    return saved;
  }

  /**
   * Only lines that were actually counted exist (an empty field is not sent), so an item nobody counted today
   * never shows as missing. A surplus alone is not news; a missing item is.
   */
  private async announceMissing(lines: { itemNameSnapshot: string; gap: number }[], actor: AuthUser): Promise<void> {
    const missing = lines.filter((l) => l.gap < 0);
    if (missing.length === 0) return;
    const total = missing.reduce((n, l) => n - l.gap, 0);
    const list = missing.slice(0, 6).map((l) => `${-l.gap} × ${l.itemNameSnapshot}`).join(', ');
    await this.notifications.notify({
      type: 'QM_COUNT_MISSING',
      audience: ['quartermaster', 'admins'],
      title: `ספירת אפסנאות: ${total === 1 ? 'חסר פריט אחד' : `חסרים ${total} פריטים`}`,
      body: `${list}${missing.length > 6 ? '…' : ''} · ${actor.displayName}`,
      url: '/reports/qm-summary',
      exceptUserId: actor.id,
    });
  }

  /** Newest first, with how many items each counted and how many of them had a gap. */
  async list(take: number, skip: number) {
    const [rows, total] = await Promise.all([
      this.prisma.qmCount.findMany({
        orderBy: { countedAt: 'desc' },
        take,
        skip,
        include: { lines: { select: { gap: true } } },
      }),
      this.prisma.qmCount.count(),
    ]);
    return {
      total,
      rows: rows.map(({ lines, ...c }) => ({
        ...c,
        itemCount: lines.length,
        gapCount: lines.filter((l) => l.gap !== 0).length,
        totalGap: lines.reduce((sum, l) => sum + l.gap, 0),
      })),
    };
  }

  async one(id: string) {
    const count = await this.prisma.qmCount.findUnique({ where: { id }, include: { lines: { orderBy: { itemNameSnapshot: 'asc' } } } });
    if (!count) throw new NotFoundException('הספירה אינה קיימת');
    return count;
  }
}
