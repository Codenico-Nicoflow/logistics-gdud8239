import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { moveAuthorizedQty } from '../items/move-authorized-qty';
import type { SubmitIntakeDto } from './dto/submit-intake.dto';
import type { InstanceStatus, IntakeRecordKind, Prisma } from '@prisma/client';

/**
 * קליטת ציוד — registering what actually arrived (from ימ"ח, חטיבה, or any
 * other source) before a תקופת שרות, so הקצאה/ניפוק work against real stock
 * rather than a spreadsheet. The source sheet names things its own way
 * ("MMX3", "לאור 3*"), so the review grid resolves every row to a real
 * catalog item before it ever reaches this service — nothing here guesses a
 * match.
 *
 * No `Movement` row is written: that log is deliberately the two actions a
 * soldier is party to, issuing and returning. Stock arriving at the armory
 * touches no soldier, so it is not one of them. It goes to `intake_records`
 * instead, the armory's own stock log, one line per מסד or bulk row that
 * really changed something (a מסד already in stock leaves nothing behind).
 */
export type IntakeDuplicate = {
  itemId: string;
  serial: string;
  status: InstanceStatus;
  /** Who holds it on an open signature, when someone does. */
  holder: string | null;
};

@Injectable()
export class IntakeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The serial rows that name a מסד already counted in stock, with where it stands, so the screen can ask what to do
   * with each before anything is written. A מסד that was only written down (a soldier holds it, `in_stock` false) is
   * not a duplicate: arriving on a sheet is what makes it stock.
   */
  async checkDuplicates(dto: SubmitIntakeDto): Promise<IntakeDuplicate[]> {
    const serialRows = dto.rows.filter((r) => r.kind === 'serial' && r.serial?.trim());
    if (serialRows.length === 0) return [];
    const found = await this.prisma.itemInstance.findMany({
      where: {
        inStock: true,
        OR: serialRows.map((r) => ({ itemId: r.itemId, serial: r.serial!.trim() })),
      },
      include: { signatures: { where: { returnedAt: null }, include: { soldier: true }, take: 1 } },
    });
    return found.map((i) => {
      const holder = i.signatures[0]?.soldier;
      return {
        itemId: i.itemId,
        serial: i.serial,
        status: i.status,
        holder: holder ? `${holder.firstName} ${holder.lastName}` : null,
      };
    });
  }

  async submit(dto: SubmitIntakeDto, actorName: string) {
    const itemIds = [...new Set(dto.rows.map((r) => r.itemId))];
    const items = await this.prisma.item.findMany({ where: { id: { in: itemIds } } });
    const itemById = new Map(items.map((i) => [i.id, i]));

    for (const row of dto.rows) {
      const item = itemById.get(row.itemId);
      if (!item) throw new NotFoundException('אחד הפריטים בשורות אינו קיים');
      if (row.kind === 'serial' && !row.serial?.trim()) {
        throw new BadRequestException(`שורת מסד ל"${item.name}" חסרה מסד`);
      }
      if (row.kind === 'bulk' && !row.quantity) {
        throw new BadRequestException(`שורת כמות ל"${item.name}" חסרה כמות`);
      }
      if (row.kind === 'bulk' && item.isSerialized) {
        throw new BadRequestException(
          `"${item.name}" דורש מסד — לא ניתן לקלוט אותו ככמותי`,
        );
      }
    }

    const record = (itemId: string, serial: string | null, quantity: number, notes?: string): Prisma.IntakeRecordCreateManyInput => ({
      kind: 'INTAKE',
      itemId,
      itemNameSnapshot: itemById.get(itemId)!.name,
      serial,
      quantity,
      notes: notes?.trim() || null,
      actorName,
    });

    return this.prisma.$transaction(async (tx) => {
      let serialsCreated = 0;
      let serialsSkipped = 0;
      let serialsAddedToQty = 0;
      let serialsRestored = 0;
      const bulkTotals = new Map<string, number>();
      const addedPerItem = new Map<string, number>();
      const added = (itemId: string): void => void addedPerItem.set(itemId, (addedPerItem.get(itemId) ?? 0) + 1);
      const log: Prisma.IntakeRecordCreateManyInput[] = [];

      for (const row of dto.rows) {
        if (row.kind === 'serial') {
          const serial = row.serial!.trim();
          const existing = await tx.itemInstance.findUnique({
            where: { itemId_serial: { itemId: row.itemId, serial } },
          });
          if (existing && existing.inStock) {
            const choice = row.onDuplicate ?? 'skip';
            if (choice === 'add_to_qty') {
              // The unit is real but its מסד is already on the books, so the only honest move is +1 on מצבה.
              serialsAddedToQty++;
              added(row.itemId);
              log.push(record(row.itemId, serial, 1, `מסד כבר קיים, נוסף למצבה בלי מסד חדש${row.notes?.trim() ? `. ${row.notes.trim()}` : ''}`));
            } else if (choice === 'restore' && existing.status !== 'OK') {
              await tx.itemInstance.update({ where: { id: existing.id }, data: { status: 'OK' } });
              serialsRestored++;
              // Only repair is a stock event; a faulty unit changing back is not.
              if (existing.status === 'IN_REPAIR') {
                log.push({ ...record(row.itemId, serial, 1, row.notes), kind: 'FROM_REPAIR' });
              }
            } else {
              serialsSkipped++;
            }
            continue;
          }
          if (existing) {
            // A מסד that was only written down (a soldier holds it) arriving on an intake sheet is now real stock.
            await tx.itemInstance.update({ where: { id: existing.id }, data: { inStock: true } });
            serialsCreated++;
            added(row.itemId);
            log.push(record(row.itemId, serial, 1, row.notes));
            continue;
          }
          await tx.itemInstance.create({
            data: { itemId: row.itemId, serial, status: 'OK', notes: row.notes?.trim() || null },
          });
          serialsCreated++;
          added(row.itemId);
          log.push(record(row.itemId, serial, 1, row.notes));
        } else {
          bulkTotals.set(row.itemId, (bulkTotals.get(row.itemId) ?? 0) + row.quantity!);
          log.push(record(row.itemId, null, row.quantity!, row.notes));
        }
      }

      for (const [itemId, count] of addedPerItem) {
        await moveAuthorizedQty(tx, itemId, count);
      }

      for (const [itemId, addQty] of bulkTotals) {
        await tx.item.update({
          where: { id: itemId },
          data: { authorizedQty: { increment: addQty } },
        });
      }

      if (log.length > 0) await tx.intakeRecord.createMany({ data: log });

      return {
        serialsCreated,
        serialsSkipped,
        serialsAddedToQty,
        serialsRestored,
        bulkItemsUpdated: bulkTotals.size,
      };
    });
  }

  /** The stock log, newest first, for the report. `from`/`to` are inclusive dates (YYYY-MM-DD). */
  records(from: string, to: string, kind?: IntakeRecordKind) {
    return this.prisma.intakeRecord.findMany({
      where: {
        at: { gte: new Date(`${from}T00:00:00+03:00`), lt: new Date(new Date(`${to}T00:00:00+03:00`).getTime() + 86_400_000) },
        ...(kind ? { kind } : {}),
      },
      orderBy: { at: 'desc' },
      take: 1000,
    });
  }
}
