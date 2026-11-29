import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeReceiptNo } from '../soldiers/receipt-no';
import type { CreateQmFormDto } from './dto/qm-form.dto';
import { planForm } from './form-plan';

const UNIQUE_VIOLATION = 'P2002';

/**
 * Signed אפסנאות forms. A form states everything a soldier holds after it is signed, so issuing, changing and
 * returning are one action: sign the new list. The previous form is superseded (never edited), the difference is
 * written as movements, and the soldier's holdings are rewritten to match. All of it lands in one transaction or
 * none of it does: he signed for a list, so the list is what is recorded.
 */
@Injectable()
export class QmFormsService {
  constructor(private readonly prisma: PrismaService) {}

  /** What the issue screen needs about one soldier: what he holds, the form that says so, and the number to suggest. */
  async stateOf(soldierId: string) {
    const soldier = await this.prisma.soldier.findUnique({ where: { id: soldierId } });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    const [latest, holdings, armoryOpen] = await Promise.all([
      this.prisma.qmForm.findFirst({
        where: { soldierId },
        orderBy: { formNo: 'desc' },
        include: { lines: { orderBy: { itemNameSnapshot: 'asc' } } },
      }),
      this.prisma.qmHolding.findMany({ where: { soldierId }, include: { item: { select: { name: true, unitOfMeasure: true } } } }),
      this.prisma.signature.count({ where: { soldierId, returnedAt: null } }),
    ]);
    return {
      soldier: {
        id: soldier.id,
        firstName: soldier.firstName,
        lastName: soldier.lastName,
        personalNumber: soldier.personalNumber,
        company: soldier.company,
        isActive: soldier.isActive,
      },
      /** The number on his armory note: what the form's receipt number is suggested from. */
      suggestedReceiptNo: normalizeReceiptNo(soldier.receiptNo) ?? normalizeReceiptNo(latest?.receiptNo),
      /** Open armory signatures, so the screen can say he also holds equipment from the armory. */
      armoryOpenCount: armoryOpen,
      latestForm: latest
        ? { id: latest.id, formNo: latest.formNo, kind: latest.kind, signedAt: latest.signedAt, receiptNo: latest.receiptNo }
        : null,
      holdings: holdings
        .map((h) => ({
          itemId: h.itemId,
          itemName: h.item.name,
          unitOfMeasure: h.item.unitOfMeasure,
          quantity: h.quantity,
          lineNotes: latest?.lines.find((l) => l.itemId === h.itemId)?.lineNotes ?? null,
        }))
        .sort((a, b) => a.itemName.localeCompare(b.itemName, 'he')),
    };
  }

  async create(dto: CreateQmFormDto, actor: AuthUser) {
    const soldier = await this.prisma.soldier.findUnique({ where: { id: dto.soldierId } });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');

    const ids = dto.lines.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('אותו פריט מופיע בטופס יותר מפעם אחת');
    const items = await this.prisma.qmItem.findMany({ where: { id: { in: ids } } });
    const itemById = new Map(items.map((i) => [i.id, i]));
    if (items.length !== ids.length) throw new NotFoundException('אחד הפריטים אינו קיים');

    const target = new Map(dto.lines.map((l) => [l.itemId, l.quantity]));
    const receiptNo = normalizeReceiptNo(dto.receiptNo) ?? normalizeReceiptNo(soldier.receiptNo);

    try {
      return await this.prisma.$transaction(async (tx) => {
        // One signer at a time per soldier, and one at a time per item: a no-op write takes the row lock (and holds
        // it to commit) without raw SQL, which this codebase bans. Items are locked in id order so two forms with
        // the same items cannot wait on each other.
        const locked = await tx.soldier.updateMany({ where: { id: soldier.id }, data: { updatedAt: new Date() } });
        if (locked.count === 0) throw new NotFoundException('החייל אינו קיים');
        for (const id of [...ids].sort()) await tx.qmItem.updateMany({ where: { id }, data: { updatedAt: new Date() } });

        const held = await tx.qmHolding.findMany({ where: { soldierId: soldier.id } });
        const current = new Map(held.map((h) => [h.itemId, h.quantity]));
        const plan = planForm(current, target);
        if (!plan) throw new BadRequestException(current.size === 0 ? 'יש לבחור לפחות פריט אחד' : 'לא בוצע שינוי בציוד של החייל');

        const gains = plan.changes.filter((c) => c.delta > 0);
        if (gains.length > 0 && !soldier.isActive) throw new BadRequestException('החייל אינו פעיל');
        for (const { itemId, delta } of gains) {
          const item = itemById.get(itemId);
          if (!item) throw new NotFoundException('אחד הפריטים אינו קיים');
          if (!item.isActive) throw new BadRequestException(`הפריט "${item.name}" אינו פעיל`);
          const { _sum } = await tx.qmHolding.aggregate({ where: { itemId }, _sum: { quantity: true } });
          const available = item.stockQty - (_sum.quantity ?? 0);
          if (delta > available) {
            throw new ConflictException(`אין מספיק "${item.name}" פנוי: נדרשים ${delta}, פנויים ${Math.max(available, 0)}`);
          }
        }

        const previous = await tx.qmForm.findFirst({ where: { soldierId: soldier.id }, orderBy: { formNo: 'desc' } });
        const counter = await tx.qmFormCounter.upsert({
          where: { battalionId: actor.battalionId },
          create: { battalionId: actor.battalionId, lastFormNo: 1 },
          update: { lastFormNo: { increment: 1 } },
        });

        const form = await tx.qmForm.create({
          data: {
            formNo: counter.lastFormNo,
            kind: plan.kind,
            soldierId: soldier.id,
            soldierNameSnapshot: `${soldier.firstName} ${soldier.lastName}`,
            personalNumberSnapshot: soldier.personalNumber,
            companySnapshot: soldier.company,
            phoneSnapshot: soldier.phone,
            receiptNo,
            signatureImage: dto.signatureImage,
            issuedByUserId: actor.id,
            issuedByNameSnapshot: actor.displayName,
            notes: dto.notes?.trim() || null,
            supersedesFormId: previous?.id ?? null,
          },
        });

        for (const line of dto.lines) {
          const item = itemById.get(line.itemId);
          if (!item) continue;
          await tx.qmFormLine.create({
            data: {
              formId: form.id,
              itemId: item.id,
              itemNameSnapshot: item.name,
              // Snapshotted so the printed form keeps the unit it was signed with.
              unitOfMeasure: item.unitOfMeasure,
              quantity: line.quantity,
              lineNotes: line.lineNotes?.trim() || null,
            },
          });
        }

        for (const { itemId, delta } of plan.changes) {
          const name = itemById.get(itemId)?.name ?? (await tx.qmItem.findUniqueOrThrow({ where: { id: itemId } })).name;
          await tx.qmMovement.create({
            data: {
              itemId,
              itemNameSnapshot: name,
              kind: delta > 0 ? 'ISSUE' : 'RETURN',
              quantity: Math.abs(delta),
              actorUserId: actor.id,
              actorNameSnapshot: actor.displayName,
              soldierId: soldier.id,
              formId: form.id,
            },
          });
        }

        await tx.qmHolding.deleteMany({ where: { soldierId: soldier.id } });
        if (dto.lines.length > 0) {
          await tx.qmHolding.createMany({
            data: dto.lines.map((l) => ({ soldierId: soldier.id, itemId: l.itemId, quantity: l.quantity })),
          });
        }

        return tx.qmForm.findUniqueOrThrow({ where: { id: form.id }, include: { lines: { orderBy: { itemNameSnapshot: 'asc' } } } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === UNIQUE_VIOLATION) {
        throw new ConflictException('הטופס של החייל עודכן בו זמנית. רעננו ונסו שוב.');
      }
      throw e;
    }
  }

  async findAll(query: { soldierId?: string; take: number; skip: number }) {
    const where = query.soldierId ? { soldierId: query.soldierId } : {};
    const [rows, total] = await Promise.all([
      this.prisma.qmForm.findMany({
        where,
        orderBy: { formNo: 'desc' },
        take: query.take,
        skip: query.skip,
        // The drawn signature is large and not needed to list forms; it comes with the form itself.
        omit: { signatureImage: true },
        include: { _count: { select: { lines: true } } },
      }),
      this.prisma.qmForm.count({ where }),
    ]);
    return { rows, total };
  }

  async findOne(id: string) {
    const form = await this.prisma.qmForm.findUnique({ where: { id }, include: { lines: { orderBy: { itemNameSnapshot: 'asc' } } } });
    if (!form) throw new NotFoundException('הטופס אינו קיים');
    return form;
  }
}
