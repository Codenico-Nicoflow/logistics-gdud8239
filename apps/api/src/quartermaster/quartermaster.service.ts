import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type QmFormKind, type QmItem, type QmMovementKind } from '@prisma/client';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateQmItemDto, IntakeDto, UpdateQmItemDto, WriteOffDto } from './dto/qm-item.dto';
import type { QueryQmLogDto } from './dto/query-qm-log.dto';
import { syncStockQty } from './sync-stock-qty';

type Tx = Prisma.TransactionClient;

/** One row of `תנועות אפסנאות`, flattened. Kinds are enum keys: the screen holds the Hebrew. */
export type QmLogRow = {
  id: string;
  kind: QmMovementKind;
  at: Date;
  itemId: string;
  itemName: string;
  quantity: number;
  reason: string | null;
  performedBy: string;
  soldierName: string | null;
  company: string | null;
  formId: string | null;
  formNo: number | null;
  formKind: QmFormKind | null;
};

const isUniqueViolation = (e: unknown): boolean => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class QuartermasterService {
  constructor(private readonly prisma: PrismaService) {}

  /** Each item with how much of it soldiers hold and how much is left on the shelf (`availableQty`). */
  async list(includeInactive: boolean): Promise<(QmItem & { heldQty: number; availableQty: number })[]> {
    const [items, held] = await Promise.all([
      this.prisma.qmItem.findMany({
        where: includeInactive ? {} : { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.qmHolding.groupBy({ by: ['itemId'], _sum: { quantity: true } }),
    ]);
    const heldBy = new Map(held.map((h) => [h.itemId, h._sum.quantity ?? 0]));
    return items.map((i) => ({ ...i, heldQty: heldBy.get(i.id) ?? 0, availableQty: i.stockQty - (heldBy.get(i.id) ?? 0) }));
  }

  async create(dto: CreateQmItemDto, actor: AuthUser): Promise<QmItem> {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('נדרש שם לפריט');
    try {
      return await this.prisma.$transaction(async (tx) => {
        // A new item goes to the end of the list: the order is the one the shelf is counted in, and a new item at the
        // top (sort order 0) would sit in front of everything imported in the file's order.
        const { _max } = await tx.qmItem.aggregate({ _max: { sortOrder: true } });
        const item = await tx.qmItem.create({
          data: {
            name,
            unitOfMeasure: dto.unitOfMeasure?.trim() || undefined,
            showInGrid: dto.showInGrid,
            sortOrder: (_max.sortOrder ?? 0) + 10,
          },
        });
        if (dto.openingQty && dto.openingQty > 0) {
          await this.record(tx, item, 'OPENING', dto.openingQty, null, actor);
          await syncStockQty(tx, item.id);
        }
        return tx.qmItem.findUniqueOrThrow({ where: { id: item.id } });
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('כבר קיים פריט בשם הזה');
      throw e;
    }
  }

  async update(id: string, dto: UpdateQmItemDto): Promise<QmItem> {
    await this.getOrThrow(id);
    const name = dto.name?.trim();
    if (dto.name !== undefined && !name) throw new BadRequestException('נדרש שם לפריט');
    try {
      return await this.prisma.qmItem.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(dto.unitOfMeasure !== undefined ? { unitOfMeasure: dto.unitOfMeasure.trim() || "יח'" } : {}),
          ...(dto.showInGrid !== undefined ? { showInGrid: dto.showInGrid } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('כבר קיים פריט בשם הזה');
      throw e;
    }
  }

  intake(id: string, dto: IntakeDto, actor: AuthUser): Promise<QmItem> {
    return this.move(id, 'INTAKE', dto.quantity, dto.note?.trim() || null, actor);
  }

  writeOff(id: string, dto: WriteOffDto, actor: AuthUser): Promise<QmItem> {
    return this.move(id, 'WRITE_OFF', dto.quantity, dto.reason.trim(), actor);
  }

  movements(itemId: string | undefined, take: number) {
    return this.prisma.qmMovement.findMany({
      where: itemId ? { itemId } : {},
      orderBy: { at: 'desc' },
      take,
    });
  }

  /**
   * `תנועות אפסנאות`: every stock and signing movement, newest first, with the soldier and form behind the ones that have
   * one. The armory's own report never lists these, and this one never lists the armory's.
   */
  async log(query: QueryQmLogDto): Promise<{ rows: QmLogRow[]; total: number }> {
    const where: Prisma.QmMovementWhereInput = {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.itemId ? { itemId: query.itemId } : {}),
      ...(query.soldierId ? { soldierId: query.soldierId } : {}),
      ...(query.company ? { form: { companySnapshot: query.company } } : {}),
      ...(query.from || query.to ? { at: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } } : {}),
      ...(query.q
        ? {
            OR: [
              { itemNameSnapshot: { contains: query.q, mode: 'insensitive' } },
              { actorNameSnapshot: { contains: query.q, mode: 'insensitive' } },
              { reason: { contains: query.q, mode: 'insensitive' } },
              { form: { soldierNameSnapshot: { contains: query.q, mode: 'insensitive' } } },
              { form: { receiptNo: { contains: query.q } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.qmMovement.findMany({
        where,
        orderBy: { at: 'desc' },
        skip: query.skip ?? 0,
        take: query.take ?? 100,
        include: { form: { select: { id: true, formNo: true, kind: true, soldierNameSnapshot: true, companySnapshot: true, receiptNo: true } } },
      }),
      this.prisma.qmMovement.count({ where }),
    ]);
    return {
      total,
      rows: rows.map((m) => ({
        id: m.id,
        kind: m.kind,
        at: m.at,
        itemId: m.itemId,
        itemName: m.itemNameSnapshot,
        quantity: m.quantity,
        reason: m.reason,
        performedBy: m.actorNameSnapshot,
        soldierName: m.form?.soldierNameSnapshot ?? null,
        company: m.form?.companySnapshot ?? null,
        formId: m.form?.id ?? null,
        formNo: m.form?.formNo ?? null,
        formKind: m.form?.kind ?? null,
      })),
    };
  }

  private async getOrThrow(id: string): Promise<QmItem> {
    const item = await this.prisma.qmItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('הפריט אינו קיים');
    return item;
  }

  /** One stock movement. The row is locked first, so two clerks writing off the same item cannot both pass the check. */
  private move(id: string, kind: QmMovementKind, quantity: number, reason: string | null, actor: AuthUser): Promise<QmItem> {
    return this.prisma.$transaction(async (tx) => {
      // A no-op write takes the row lock (and holds it to commit) without raw SQL, which this codebase bans.
      const { count } = await tx.qmItem.updateMany({ where: { id }, data: { updatedAt: new Date() } });
      if (count === 0) throw new NotFoundException('הפריט אינו קיים');
      const item = await tx.qmItem.findUnique({ where: { id } });
      if (!item) throw new NotFoundException('הפריט אינו קיים');
      if (!item.isActive) throw new BadRequestException('הפריט מושבת');
      if (kind === 'WRITE_OFF') {
        // Only what is on the shelf can leave: equipment a soldier holds is returned first, then written off.
        const { _sum } = await tx.qmHolding.aggregate({ where: { itemId: id }, _sum: { quantity: true } });
        const held = _sum.quantity ?? 0;
        const available = item.stockQty - held;
        if (quantity > available) {
          throw new ConflictException(
            held > 0
              ? `אי אפשר לגרוע ${quantity}: במצבה ${item.stockQty}, מתוכם ${held} אצל חיילים, ופנויים ${available}`
              : `אי אפשר לגרוע ${quantity}: במצבה יש רק ${item.stockQty}`,
          );
        }
      }
      await this.record(tx, item, kind, quantity, reason, actor);
      await syncStockQty(tx, id);
      return tx.qmItem.findUniqueOrThrow({ where: { id } });
    });
  }

  private record(tx: Tx, item: QmItem, kind: QmMovementKind, quantity: number, reason: string | null, actor: AuthUser) {
    return tx.qmMovement.create({
      data: {
        itemId: item.id,
        itemNameSnapshot: item.name,
        kind,
        quantity,
        reason,
        actorUserId: actor.id,
        actorNameSnapshot: actor.displayName,
      },
    });
  }
}
