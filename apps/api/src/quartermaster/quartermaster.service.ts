import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type QmItem, type QmMovementKind } from '@prisma/client';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateQmItemDto, IntakeDto, UpdateQmItemDto, WriteOffDto } from './dto/qm-item.dto';
import { syncStockQty } from './sync-stock-qty';

type Tx = Prisma.TransactionClient;

const isUniqueViolation = (e: unknown): boolean => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class QuartermasterService {
  constructor(private readonly prisma: PrismaService) {}

  list(includeInactive: boolean): Promise<QmItem[]> {
    return this.prisma.qmItem.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async create(dto: CreateQmItemDto, actor: AuthUser): Promise<QmItem> {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('נדרש שם לפריט');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const item = await tx.qmItem.create({
          data: {
            name,
            unitOfMeasure: dto.unitOfMeasure?.trim() || undefined,
            showInGrid: dto.showInGrid,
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
      if (kind === 'WRITE_OFF' && quantity > item.stockQty) {
        throw new ConflictException(`אי אפשר לגרוע ${quantity}: במצבה יש רק ${item.stockQty}`);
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
