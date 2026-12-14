import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type QmItem, type Soldier } from '@prisma/client';
import type { AuthUser } from '../auth/auth.types';
import { findOperationalServicePeriod } from '../common/active-service-period';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeReceiptNo } from '../soldiers/receipt-no';
import type { CreateQmFormDto } from './dto/qm-form.dto';
import { syncStockQty } from './sync-stock-qty';
import { planForm } from './form-plan';

const UNIQUE_VIOLATION = 'P2002';

type Db = Pick<Prisma.TransactionClient, 'servicePeriod' | 'soldierEnlistment'>;

/** Where the soldier stands for the running תעסוקה: no period at all, enlisted, or not. */
async function enlistmentOf(db: Db, soldierId: string): Promise<'no-period' | 'enlisted' | 'not-enlisted'> {
  const period = await findOperationalServicePeriod(db);
  if (!period) return 'no-period';
  const row = await db.soldierEnlistment.findUnique({ where: { soldierId_servicePeriodId: { soldierId, servicePeriodId: period.id } } });
  return row ? 'enlisted' : 'not-enlisted';
}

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
    const enlistment = await enlistmentOf(this.prisma, soldierId);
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
      /** Where he stands for the running תעסוקה; equipment can only be handed to an enlisted soldier. */
      enlistment,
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
    if (items.length !== ids.length) throw new NotFoundException('אחד הפריטים אינו קיים');

    try {
      return await this.prisma.$transaction((tx) =>
        this.apply(tx, {
          soldier,
          lines: dto.lines,
          itemById: new Map(items.map((i) => [i.id, i])),
          actor,
          receiptNo: normalizeReceiptNo(dto.receiptNo) ?? normalizeReceiptNo(soldier.receiptNo),
          signatureImage: dto.signatureImage ?? null,
          notes: dto.notes?.trim() || null,
          raiseStock: dto.raiseStock === true,
        }),
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === UNIQUE_VIOLATION) {
        throw new ConflictException('הטופס של החייל עודכן בו זמנית. רעננו ונסו שוב.');
      }
      throw e;
    }
  }

  /**
   * What a soldier already held when the Excel sheet was imported, recorded as his first form. It is the one form
   * nobody signed (the next real one supersedes it), so it carries no signature and says so on the sheet. Only for a
   * soldier who has no form yet: an import never overwrites anything that was signed.
   */
  async openingBalance(
    tx: Prisma.TransactionClient,
    params: { soldierId: string; lines: { itemId: string; quantity: number; lineNotes?: string }[]; actor: AuthUser },
  ) {
    const soldier = await tx.soldier.findUnique({ where: { id: params.soldierId } });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    if ((await tx.qmForm.count({ where: { soldierId: soldier.id } })) > 0) {
      throw new ConflictException('לחייל כבר יש טופס אפסנאות: יתרת פתיחה אפשרית רק לפני הטופס הראשון');
    }
    const items = await tx.qmItem.findMany({ where: { id: { in: params.lines.map((l) => l.itemId) } } });
    return this.apply(tx, {
      soldier,
      lines: params.lines,
      itemById: new Map(items.map((i) => [i.id, i])),
      actor: params.actor,
      receiptNo: null,
      signatureImage: null,
      notes: 'יתרת פתיחה: מיובא מקובץ אקסל, לא נחתם',
      opening: true,
    });
  }

  /** The one place a form is written: locks, checks the shelf, then the form, its lines, the movements and the holdings. */
  private async apply(
    tx: Prisma.TransactionClient,
    p: {
      soldier: Soldier;
      lines: { itemId: string; quantity: number; lineNotes?: string }[];
      itemById: Map<string, QmItem>;
      actor: AuthUser;
      receiptNo: string | null;
      signatureImage: string | null;
      notes: string | null;
      opening?: boolean;
      raiseStock?: boolean;
    },
  ) {
    const { soldier, lines, itemById, actor } = p;
    const ids = lines.map((l) => l.itemId);
    const target = new Map(lines.map((l) => [l.itemId, l.quantity]));

    // One signer at a time per soldier, and one at a time per item: a no-op write takes the row lock (and holds it to
    // commit) without raw SQL, which this codebase bans. Items are locked in id order so two forms with the same
    // items cannot wait on each other.
    const locked = await tx.soldier.updateMany({ where: { id: soldier.id }, data: { updatedAt: new Date() } });
    if (locked.count === 0) throw new NotFoundException('החייל אינו קיים');
    for (const id of [...ids].sort()) await tx.qmItem.updateMany({ where: { id }, data: { updatedAt: new Date() } });

    const held = await tx.qmHolding.findMany({ where: { soldierId: soldier.id } });
    const current = new Map(held.map((h) => [h.itemId, h.quantity]));
    const plan = planForm(current, target);
    if (!plan) throw new BadRequestException(current.size === 0 ? 'יש לבחור לפחות פריט אחד' : 'לא בוצע שינוי בציוד של החייל');

    const gains = plan.changes.filter((c) => c.delta > 0);
    // Handing equipment over is signed for; taking it back is not (the armory's returns are not signed either). The
    // record still lands as a form, so the history and the soldier's live list stay one chain.
    if (gains.length > 0 && !p.signatureImage && !p.opening) throw new BadRequestException('נדרשת חתימת החייל');
    // An opening balance records what he already has, so it does not need him to be active.
    if (gains.length > 0 && !soldier.isActive && !p.opening) throw new BadRequestException('החייל אינו פעיל');
    // The same gate as a weapon in the armory: equipment goes only to a soldier שלישות has marked מחויל for the
    // running תעסוקה. Taking equipment back, and an opening balance, never ask.
    if (gains.length > 0 && !p.opening) {
      const state = await enlistmentOf(tx, soldier.id);
      if (state === 'no-period') throw new BadRequestException('אין תעסוקה מבצעית פעילה כעת — לא ניתן לנפק ציוד');
      if (state === 'not-enlisted') {
        throw new BadRequestException(`${soldier.firstName} ${soldier.lastName} אינו מחויל לתקופת השרות הנוכחית — לא ניתן לנפק ציוד`);
      }
    }
    // מצבה is what the books say the unit owns, and the books can be behind what is physically out. Going past it is
    // allowed only when the operator confirmed it (`raiseStock`); the stock is then raised by the shortfall below.
    const shortages: { itemId: string; name: string; needed: number; available: number; shortBy: number }[] = [];
    for (const { itemId, delta } of gains) {
      const item = itemById.get(itemId);
      if (!item) throw new NotFoundException('אחד הפריטים אינו קיים');
      if (!item.isActive) throw new BadRequestException(`הפריט "${item.name}" אינו פעיל`);
      const { _sum } = await tx.qmHolding.aggregate({ where: { itemId }, _sum: { quantity: true } });
      const available = Math.max(item.stockQty - (_sum.quantity ?? 0), 0);
      if (delta > available) shortages.push({ itemId, name: item.name, needed: delta, available, shortBy: delta - available });
    }
    if (shortages.length > 0 && !p.raiseStock) {
      const first = shortages[0];
      throw new ConflictException({
        statusCode: 409,
        code: 'QM_OVER_STOCK',
        shortages,
        message: `${first ? `אין מספיק "${first.name}" פנוי: נדרשים ${first.needed}, פנויים ${first.available}` : ''}${shortages.length > 1 ? ` (ועוד ${shortages.length - 1} פריטים)` : ''}`,
      });
    }
    for (const s of shortages) {
      await tx.qmMovement.create({
        data: {
          itemId: s.itemId,
          itemNameSnapshot: s.name,
          kind: 'INTAKE',
          quantity: s.shortBy,
          reason: `המצבה הועלתה בניפוק: אצל החייל יותר ממה שנרשם (${s.shortBy} מעל המצבה)`,
          actorUserId: actor.id,
          actorNameSnapshot: actor.displayName,
          soldierId: soldier.id,
        },
      });
      await syncStockQty(tx, s.itemId);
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
        // Handing nothing over is a return, whole or partial: it is the kind that needs no signature.
        kind: p.opening ? 'OPENING' : gains.length === 0 ? 'RETURN' : plan.kind,
        soldierId: soldier.id,
        soldierNameSnapshot: `${soldier.firstName} ${soldier.lastName}`,
        personalNumberSnapshot: soldier.personalNumber,
        companySnapshot: soldier.company,
        phoneSnapshot: soldier.phone,
        receiptNo: p.receiptNo,
        signatureImage: gains.length > 0 ? p.signatureImage : null,
        issuedByUserId: actor.id,
        issuedByNameSnapshot: actor.displayName,
        notes: p.notes,
        supersedesFormId: previous?.id ?? null,
      },
    });

    for (const line of lines) {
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
          reason: p.opening ? 'יתרת פתיחה' : null,
          actorUserId: actor.id,
          actorNameSnapshot: actor.displayName,
          soldierId: soldier.id,
          formId: form.id,
        },
      });
    }

    await tx.qmHolding.deleteMany({ where: { soldierId: soldier.id } });
    if (lines.length > 0) {
      await tx.qmHolding.createMany({ data: lines.map((l) => ({ soldierId: soldier.id, itemId: l.itemId, quantity: l.quantity })) });
    }

    return tx.qmForm.findUniqueOrThrow({ where: { id: form.id }, include: { lines: { orderBy: { itemNameSnapshot: 'asc' } } } });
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

  /**
   * The latest signed form of every soldier of a company who holds אפסנאות equipment, for printing them in one go.
   * A soldier holding nothing has nothing to file, so he is left out.
   */
  async latestFormsOfCompany(company: string) {
    const exists = await this.prisma.company.findFirst({ where: { code: company }, select: { code: true } });
    if (!exists) throw new NotFoundException('הפלוגה אינה קיימת');
    const holders = await this.prisma.soldier.findMany({
      where: { company, qmHoldings: { some: {} } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      select: { id: true },
    });
    const forms = [];
    let withoutForm = 0;
    for (const { id } of holders) {
      const latest = await this.prisma.qmForm.findFirst({ where: { soldierId: id }, orderBy: { formNo: 'desc' }, select: { id: true } });
      if (!latest) {
        withoutForm += 1;
        continue;
      }
      forms.push(await this.findOne(latest.id));
    }
    return { soldiers: holders.length, forms, withoutForm };
  }
}
