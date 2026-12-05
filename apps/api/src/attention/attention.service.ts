import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth.types';
import { ITEM_ORDER } from '../common/item-order';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityEventsService, SecurityEventType } from '../security-events/security-events.service';
import type { AssignItemDto, DismissDto, ResolveConflictDto, SetSerialDto, StockItemDto, StockSerialDto } from './dto/attention.dto';

const NOTE = 'טיפול בדרוש טיפול';

export type PersonRef = { id: string | null; name: string; company: string | null };

export type AttentionList = {
  counts: { missingSerial: number; stockGap: number; needsItem: number; serialConflict: number; missingPersonalNumber: number; total: number };
  /** Serial items whose מצבה is not the number of מסדים counted in it. `uncounted` are registered but not counted. */
  stockGaps: { itemId: string; itemName: string; authorized: number; counted: number; uncounted: number }[];
  missingSerial: { signatureId: string; soldier: PersonRef; item: { id: string; name: string }; receiptNo: string | null; signedAt: string }[];
  needsItem: { issueId: string; soldier: PersonRef; serial: string | null; receiptNo: string | null; detail: string; rowNumber: number }[];
  serialConflicts: { itemId: string; itemName: string; serial: string; claimants: { issueId: string; soldier: PersonRef; rowNumber: number }[] }[];
  missingPersonalNumber: { soldier: PersonRef & { id: string }; itemCount: number }[];
};

/**
 * The דרוש טיפול list: everything an import or an old habit left that a person has to decide, each with the action
 * that settles it. Some of it is read live (a signed item that needs a מסד but has none; a soldier with no מ.א.), so it
 * is always the current truth and clears itself the moment the data is fixed anywhere. The rest is what a file could
 * not settle (a row with no item type, a מסד listed for two soldiers), kept in `import_issues` until someone decides.
 */
@Injectable()
export class AttentionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
  ) {}

  async list(): Promise<AttentionList> {
    const [signatures, issues, noNumber] = await Promise.all([
      this.prisma.signature.findMany({
        where: { returnedAt: null, itemInstanceId: null, item: { isSerialized: true, isActive: true } },
        include: { soldier: true, item: { select: { id: true, name: true } } },
        orderBy: [{ signedAt: 'asc' }],
      }),
      this.prisma.importIssue.findMany({ where: { resolvedAt: null, kind: { in: ['UNKNOWN_ITEM', 'DUPLICATE_SERIAL'] } }, orderBy: [{ rowNumber: 'asc' }] }),
      this.prisma.soldier.findMany({
        where: { isActive: true, OR: [{ personalNumber: null }, { personalNumber: '' }] },
        include: { _count: { select: { signatures: { where: { returnedAt: null } } } } },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      }),
    ]);

    const soldierIds = [...new Set(issues.flatMap((i) => (i.soldierId ? [i.soldierId] : [])))];
    const soldiers = await this.prisma.soldier.findMany({ where: { id: { in: soldierIds } } });
    const itemIds = [...new Set(issues.flatMap((i) => (i.itemId ? [i.itemId] : [])))];
    const items = await this.prisma.item.findMany({ where: { id: { in: itemIds } }, select: { id: true, name: true } });
    const soldierOf = new Map(soldiers.map((s) => [s.id, s]));
    const itemName = new Map(items.map((i) => [i.id, i.name]));
    const person = (id: string | null, fallback: string): PersonRef => {
      const s = id ? soldierOf.get(id) : undefined;
      return s ? { id: s.id, name: `${s.firstName} ${s.lastName}`, company: s.company } : { id, name: fallback, company: null };
    };
    // The text a row was read as is `item | serial | soldier | company`: the soldier is the third part.
    const nameInRaw = (raw: string): string => raw.split(' | ')[2]?.trim() || 'חייל לא מזוהה';

    const conflicts = new Map<string, AttentionList['serialConflicts'][number]>();
    for (const i of issues.filter((x) => x.kind === 'DUPLICATE_SERIAL' && x.itemId && x.serial)) {
      const key = `${i.itemId}|${i.serial}`;
      const group = conflicts.get(key) ?? { itemId: i.itemId as string, itemName: itemName.get(i.itemId as string) ?? '', serial: i.serial as string, claimants: [] };
      group.claimants.push({ issueId: i.id, soldier: person(i.soldierId, nameInRaw(i.rawRow)), rowNumber: i.rowNumber });
      conflicts.set(key, group);
    }

    const out: AttentionList = {
      counts: { missingSerial: 0, stockGap: 0, needsItem: 0, serialConflict: 0, missingPersonalNumber: 0, total: 0 },
      stockGaps: await this.stockGaps(),
      missingSerial: signatures.map((s) => ({
        signatureId: s.id,
        soldier: { id: s.soldier.id, name: `${s.soldier.firstName} ${s.soldier.lastName}`, company: s.soldier.company },
        item: s.item,
        receiptNo: s.receiptNo,
        signedAt: s.signedAt.toISOString(),
      })),
      needsItem: issues
        .filter((i) => i.kind === 'UNKNOWN_ITEM')
        .map((i) => ({ issueId: i.id, soldier: person(i.soldierId, nameInRaw(i.rawRow)), serial: i.serial, receiptNo: i.receiptNo, detail: i.detail, rowNumber: i.rowNumber })),
      serialConflicts: [...conflicts.values()],
      missingPersonalNumber: noNumber.map((s) => ({ soldier: { id: s.id, name: `${s.firstName} ${s.lastName}`, company: s.company }, itemCount: s._count.signatures })),
    };
    out.counts = {
      missingSerial: out.missingSerial.length,
      stockGap: out.stockGaps.length,
      needsItem: out.needsItem.length,
      serialConflict: out.serialConflicts.length,
      missingPersonalNumber: out.missingPersonalNumber.length,
      total: out.missingSerial.length + out.stockGaps.length + out.needsItem.length + out.serialConflicts.length + out.missingPersonalNumber.length,
    };
    return out;
  }

  private async stockGaps(): Promise<AttentionList['stockGaps']> {
    const [items, instances] = await Promise.all([
      this.prisma.item.findMany({ where: { isActive: true, isSerialized: true }, select: { id: true, name: true, authorizedQty: true }, orderBy: ITEM_ORDER }),
      this.prisma.itemInstance.groupBy({ by: ['itemId', 'inStock'], _count: { _all: true } }),
    ]);
    const of = (itemId: string, inStock: boolean): number => instances.find((i) => i.itemId === itemId && i.inStock === inStock)?._count._all ?? 0;
    return items.flatMap((item) => {
      const counted = of(item.id, true);
      return counted === item.authorizedQty ? [] : [{ itemId: item.id, itemName: item.name, authorized: item.authorizedQty, counted, uncounted: of(item.id, false) }];
    });
  }

  /** A unit that is already in מצבה gets its מסד: registered as counted, so the number does not move. */
  async addStockSerial(dto: StockSerialDto, actor: AuthUser): Promise<{ ok: true }> {
    const serial = dto.serial.trim();
    if (!serial) throw new BadRequestException('יש להזין מסד');
    await this.prisma.$transaction(async (tx) => {
      const { item, missing } = await this.gapOf(tx, dto.itemId);
      if (missing <= 0) throw new ConflictException(`אין ל-${item.name} יחידות בלי מסד. להוספת יחידה חדשה מוסיפים מסד בקטלוג`);
      const found = await tx.itemInstance.findUnique({ where: { itemId_serial: { itemId: item.id, serial } } });
      if (found?.inStock) throw new ConflictException(`מסד "${serial}" כבר רשום ונספר ב-${item.name}`);
      if (found) await tx.itemInstance.update({ where: { id: found.id }, data: { inStock: true } });
      else await tx.itemInstance.create({ data: { itemId: item.id, serial } });
      await this.audit(tx, actor, `מסד ${serial} נוסף למצבת ${item.name}`);
    });
    return { ok: true };
  }

  /** Counts מסדים that are already written down (usually on soldiers) as the missing ones, up to the gap. */
  async countRegistered(dto: StockItemDto, actor: AuthUser): Promise<{ counted: number }> {
    return this.prisma.$transaction(async (tx) => {
      const { item, missing } = await this.gapOf(tx, dto.itemId);
      if (missing <= 0) throw new ConflictException('אין יחידות בלי מסד');
      const waiting = await tx.itemInstance.findMany({
        where: { itemId: item.id, inStock: false },
        include: { signatures: { where: { returnedAt: null }, select: { id: true } } },
        orderBy: { createdAt: 'asc' },
      });
      // The ones a soldier holds are the surest to exist.
      const chosen = [...waiting].sort((a, b) => b.signatures.length - a.signatures.length).slice(0, missing);
      await tx.itemInstance.updateMany({ where: { id: { in: chosen.map((c) => c.id) } }, data: { inStock: true } });
      await this.audit(tx, actor, `${chosen.length} מסדים רשומים שויכו למצבת ${item.name}`);
      return { counted: chosen.length };
    });
  }

  /** מצבה is set to the number of counted מסדים. A change to the armory's own number, so only an admin. */
  async alignStock(dto: StockItemDto, actor: AuthUser): Promise<{ authorized: number }> {
    if (actor.role !== 'admin') throw new ForbiddenException('רק מנהל יכול לשנות מצבה');
    return this.prisma.$transaction(async (tx) => {
      const { item, counted } = await this.gapOf(tx, dto.itemId);
      await tx.item.update({ where: { id: item.id }, data: { authorizedQty: counted } });
      await this.audit(tx, actor, `מצבת ${item.name} שונתה מ-${item.authorizedQty} ל-${counted}`);
      return { authorized: counted };
    });
  }

  private async gapOf(tx: Prisma.TransactionClient, itemId: string) {
    const item = await tx.item.findUnique({ where: { id: itemId } });
    if (!item || !item.isActive || !item.isSerialized) throw new NotFoundException('הפריט אינו פריט מסד פעיל');
    const counted = await tx.itemInstance.count({ where: { itemId, inStock: true } });
    return { item, counted, missing: item.authorizedQty - counted };
  }

  /** Gives a signed item the מסד it was imported without. The signature keeps its history; nothing is issued again. */
  async setSerial(dto: SetSerialDto, actor: AuthUser): Promise<{ ok: true }> {
    const serial = dto.serial.trim();
    if (!serial) throw new BadRequestException('יש להזין מסד');
    await this.prisma.$transaction(async (tx) => {
      const sig = await tx.signature.findUnique({ where: { id: dto.signatureId }, include: { item: true, soldier: true } });
      if (!sig || sig.returnedAt) throw new NotFoundException('החתימה אינה פעילה');
      if (sig.itemInstanceId) throw new ConflictException('לחתימה כבר יש מסד');
      const instance = await this.claimInstance(tx, sig.itemId, serial, sig.soldierId);
      await this.giveSerialToOneUnit(tx, sig, instance.id);
      await tx.importIssue.updateMany({
        where: { signatureId: sig.id, resolvedAt: null },
        data: { resolvedAt: new Date(), resolvedByUserId: actor.id, resolution: `נוסף מסד ${serial}` },
      });
      await this.audit(tx, actor, `מסד ${serial} נוסף ל-${sig.item.name} של ${sig.soldier.firstName} ${sig.soldier.lastName}`);
    });
    return { ok: true };
  }

  /** A row the file left without a usable item type: a person says what it is, and it is signed to the soldier. */
  async assign(issueId: string, dto: AssignItemDto, actor: AuthUser): Promise<{ ok: true }> {
    await this.prisma.$transaction(async (tx) => {
      const issue = await tx.importIssue.findUnique({ where: { id: issueId } });
      if (!issue || issue.resolvedAt || issue.kind !== 'UNKNOWN_ITEM') throw new NotFoundException('הפריט כבר טופל');
      if (!issue.soldierId) throw new BadRequestException('השורה לא משויכת לחייל');
      const item = await tx.item.findUnique({ where: { id: dto.itemId } });
      if (!item || !item.isActive) throw new BadRequestException('הפריט אינו קיים בקטלוג');
      const serial = dto.serial?.trim() || issue.serial;
      const result = await this.sign(tx, { soldierId: issue.soldierId, item, serial, receiptNo: issue.receiptNo }, actor);
      await tx.importIssue.update({
        where: { id: issue.id },
        data: { resolvedAt: new Date(), resolvedByUserId: actor.id, resolution: result === 'already' ? `כבר רשום על החייל: ${item.name}` : `נרשם: ${item.name}${serial ? ` ${serial}` : ''}` },
      });
      await this.audit(tx, actor, `שורה ${issue.rowNumber} נרשמה כ-${item.name}${serial ? ` ${serial}` : ''}`);
    });
    return { ok: true };
  }

  /** A מסד the file lists for two soldiers: the one who really holds it gets it, or nobody for now. */
  async resolveConflict(dto: ResolveConflictDto, actor: AuthUser): Promise<{ ok: true }> {
    const serial = dto.serial.trim();
    await this.prisma.$transaction(async (tx) => {
      const open = await tx.importIssue.findMany({ where: { kind: 'DUPLICATE_SERIAL', itemId: dto.itemId, serial, resolvedAt: null } });
      if (open.length === 0) throw new NotFoundException('המסד כבר טופל');
      let resolution = 'לא נרשם על אף אחד';
      if (dto.soldierId) {
        if (!open.some((i) => i.soldierId === dto.soldierId)) throw new BadRequestException('החייל אינו אחד מהמופיעים במסד הזה');
        const item = await tx.item.findUniqueOrThrow({ where: { id: dto.itemId } });
        const holder = open.find((i) => i.soldierId === dto.soldierId);
        // The import recorded each soldier as holding the item without a מסד: the chosen one's unit gets the מסד (the
        // others keep theirs without one, still on the list as missing a מסד). If he has no such unit, one is signed.
        const unit = await tx.signature.findFirst({
          where: { soldierId: dto.soldierId, itemId: dto.itemId, itemInstanceId: null, returnedAt: null },
          orderBy: { signedAt: 'asc' },
        });
        if (unit && item.isSerialized) {
          const instance = await this.claimInstance(tx, dto.itemId, serial, dto.soldierId);
          await this.giveSerialToOneUnit(tx, unit, instance.id);
        } else {
          await this.sign(tx, { soldierId: dto.soldierId, item, serial, receiptNo: holder?.receiptNo ?? null }, actor);
        }
        const who = await tx.soldier.findUniqueOrThrow({ where: { id: dto.soldierId } });
        resolution = `נרשם על ${who.firstName} ${who.lastName}`;
      }
      await tx.importIssue.updateMany({ where: { id: { in: open.map((i) => i.id) } }, data: { resolvedAt: new Date(), resolvedByUserId: actor.id, resolution } });
      await this.audit(tx, actor, `מסד ${serial}: ${resolution}`);
    });
    return { ok: true };
  }

  async dismiss(issueId: string, dto: DismissDto, actor: AuthUser): Promise<{ ok: true }> {
    const issue = await this.prisma.importIssue.findUnique({ where: { id: issueId } });
    if (!issue || issue.resolvedAt) throw new NotFoundException('הפריט כבר טופל');
    await this.prisma.importIssue.update({
      where: { id: issueId },
      data: { resolvedAt: new Date(), resolvedByUserId: actor.id, resolution: dto.note?.trim() ? `בוטל: ${dto.note.trim()}` : 'בוטל ידנית' },
    });
    await this.events.record(SecurityEventType.ARMORY_ATTENTION_FIX, { actorUserId: actor.id, detail: `שורה ${issue.rowNumber} בוטלה`.slice(0, 500) });
    return { ok: true };
  }

  /** The instance for a serial: a new one, or the existing one if nobody else holds it and it is usable. */
  private async claimInstance(tx: Prisma.TransactionClient, itemId: string, serial: string, forSoldierId: string): Promise<{ id: string }> {
    const found = await tx.itemInstance.findUnique({
      where: { itemId_serial: { itemId, serial } },
      include: { signatures: { where: { returnedAt: null }, include: { soldier: true } } },
    });
    // A מסד typed here records what the soldier holds; it is not new stock.
    if (!found) return tx.itemInstance.create({ data: { itemId, serial, inStock: false } });
    if (found.status !== 'OK') throw new BadRequestException(`מסד ${serial} מסומן "${found.status}" ולא ניתן לרשום אותו`);
    const holder = found.signatures[0];
    if (holder && holder.soldierId !== forSoldierId) throw new ConflictException(`מסד ${serial} חתום כבר על ${holder.soldier.firstName} ${holder.soldier.lastName}`);
    if (holder) throw new ConflictException(`מסד ${serial} כבר חתום על אותו חייל`);
    return found;
  }

  /**
   * One unit of a signature without a מסד gets it. A signature of several units (a soldier has one per item) gives up one
   * unit to a new signature of its own; the rest stay as they are, still missing a מסד.
   */
  private async giveSerialToOneUnit(
    tx: Prisma.TransactionClient,
    sig: { id: string; soldierId: string; itemId: string; quantity: number; receiptNo: string | null; notes: string | null; signedAt: Date; signedByUserId: string },
    itemInstanceId: string,
  ): Promise<void> {
    if (sig.quantity <= 1) {
      await tx.signature.update({ where: { id: sig.id }, data: { itemInstanceId, needsAttention: false } });
      return;
    }
    await tx.signature.update({ where: { id: sig.id }, data: { quantity: { decrement: 1 } } });
    await tx.signature.create({
      data: { soldierId: sig.soldierId, itemId: sig.itemId, itemInstanceId, quantity: 1, receiptNo: sig.receiptNo, notes: sig.notes, signedAt: sig.signedAt, signedByUserId: sig.signedByUserId },
    });
  }

  /** Signs an item to a soldier like a hand issue does (signature plus an ISSUE movement). */
  private async sign(
    tx: Prisma.TransactionClient,
    a: { soldierId: string; item: { id: string; name: string; isSerialized: boolean }; serial: string | null; receiptNo: string | null },
    actor: AuthUser,
  ): Promise<'signed' | 'already'> {
    const soldier = await tx.soldier.findUniqueOrThrow({ where: { id: a.soldierId } });
    let itemInstanceId: string | null = null;
    if (a.serial) {
      const found = await tx.itemInstance.findUnique({
        where: { itemId_serial: { itemId: a.item.id, serial: a.serial } },
        include: { signatures: { where: { returnedAt: null } } },
      });
      if (found?.signatures[0]?.soldierId === a.soldierId) return 'already';
      itemInstanceId = (await this.claimInstance(tx, a.item.id, a.serial, a.soldierId)).id;
    }
    const flagged = a.item.isSerialized && !a.serial;
    // A soldier has one open signature without a מסד per item: another unit joins it.
    const open = !a.serial ? await tx.signature.findFirst({ where: { soldierId: a.soldierId, itemId: a.item.id, itemInstanceId: null, returnedAt: null } }) : null;
    const signature = open
      ? await tx.signature.update({ where: { id: open.id }, data: { quantity: { increment: 1 }, ...(a.receiptNo ? { receiptNo: a.receiptNo } : {}), ...(flagged ? { needsAttention: true } : {}) } })
      : await tx.signature.create({
          data: { soldierId: a.soldierId, itemId: a.item.id, itemInstanceId, quantity: 1, receiptNo: a.receiptNo, needsAttention: flagged, signedByUserId: actor.id },
        });
    await tx.movement.create({
      data: {
        action: 'ISSUE',
        soldierId: a.soldierId,
        soldierNameSnapshot: `${soldier.firstName} ${soldier.lastName}`,
        companySnapshot: soldier.company,
        itemId: a.item.id,
        itemNameSnapshot: a.item.name,
        serialSnapshot: a.serial,
        quantity: 1,
        receiptNo: a.receiptNo,
        performedByUserId: actor.id,
        performedByNameSnapshot: actor.displayName,
        notes: NOTE,
        signatureId: signature.id,
      },
    });
    return 'signed';
  }

  private async audit(tx: Prisma.TransactionClient, actor: AuthUser, detail: string): Promise<void> {
    void tx;
    await this.events.record(SecurityEventType.ARMORY_ATTENTION_FIX, { actorUserId: actor.id, detail: detail.slice(0, 500) });
  }
}
