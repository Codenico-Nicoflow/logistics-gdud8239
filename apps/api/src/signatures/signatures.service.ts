import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Item, type ItemInstance, type Signature, type Soldier } from '@prisma/client';
import { storedQtyForSignature } from '../ifsun/stored-qty';
import { PrismaService } from '../prisma/prisma.service';
import { ModulesService } from '../modules/modules.service';
import { qmKindsHeld, wouldClearArmory } from '../quartermaster/armory-link';
import { SecurityEventsService, SecurityEventType } from '../security-events/security-events.service';
import { findOperationalServicePeriod } from '../common/active-service-period';
import type { AuthUser } from '../auth/auth.types';
import type { IssueDto } from './dto/issue.dto';
import type { ReturnDto } from './dto/return.dto';
import type { ReturnManyDto } from './dto/return-many.dto';
import { RETURN_EVERYONE_PHRASE, type ReturnEveryoneDto } from './dto/return-everyone.dto';
import type { QuerySignaturesDto } from './dto/query-signatures.dto';
import type { Paginated } from '../common/pagination.dto';
import type { CompanyCode } from '../companies/company-code';
import { CompaniesService } from '../companies/companies.service';
import { NotificationsService } from '../notifications/notifications.service';

/** Postgres error code for a unique-constraint violation. */
const UNIQUE_VIOLATION = 'P2002';

/**
 * Search matches a soldier's name, מ.א. or an item's מסד.
 *
 * A full name is split so "נריה אדלר" matches, since first and last names are
 * separate columns and a plain `contains` on either would miss it.
 */
function searchClauses(raw: string): Prisma.SignatureWhereInput[] {
  const q = raw.trim();
  const clauses: Prisma.SignatureWhereInput[] = [
    { soldier: { firstName: { contains: q, mode: 'insensitive' } } },
    { soldier: { lastName: { contains: q, mode: 'insensitive' } } },
    { soldier: { personalNumber: { contains: q } } },
    { itemInstance: { serial: { contains: q, mode: 'insensitive' } } },
  ];

  // Every word of a long or compound name must be found in the first or the last name, in any order.
  const parts = q.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    clauses.push({
      AND: parts.map((word) => ({
        OR: [
          { soldier: { firstName: { contains: word, mode: 'insensitive' } } },
          { soldier: { lastName: { contains: word, mode: 'insensitive' } } },
        ],
      })),
    });
  }
  return clauses;
}

/** The soldier fields the audit snapshot needs. */
type SoldierRef = {
  id: string;
  firstName: string;
  lastName: string;
  company: CompanyCode;
};

/** The same search as `searchClauses`, expressed against a soldier row. */
function soldierClauses(raw: string): Prisma.SoldierWhereInput[] {
  const q = raw.trim();
  const clauses: Prisma.SoldierWhereInput[] = [
    { firstName: { contains: q, mode: 'insensitive' } },
    { lastName: { contains: q, mode: 'insensitive' } },
    { personalNumber: { contains: q } },
    // The note beside the weapon is how the armory looks someone up.
    { receiptNo: { contains: q } },
    // A מסד identifies a weapon, and the person holding it is the answer.
    { signatures: { some: { returnedAt: null, itemInstance: { serial: { contains: q, mode: 'insensitive' } } } } },
  ];

  const parts = q.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    clauses.push({
      AND: parts.map((word) => ({
        OR: [{ firstName: { contains: word, mode: 'insensitive' } }, { lastName: { contains: word, mode: 'insensitive' } }],
      })),
    });
  }
  return clauses;
}

/** A soldier released from the armory while still holding אפסנאות equipment (an admin's override). */
export type ReleasedWithQm = { soldierId: string; name: string; company: CompanyCode; kinds: number };

@Injectable()
export class SignaturesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly modules: ModulesService,
    private readonly events: SecurityEventsService,
    private readonly notifications: NotificationsService,
    private readonly companies: CompaniesService,
  ) {}

  /**
   * Soldiers an admin let leave the armory clear while אפסנאות still had equipment on them, per transaction. Kept
   * aside and announced only after the commit: a return that rolled back must not tell anyone a soldier left.
   */
  private readonly releases = new WeakMap<object, ReleasedWithQm[]>();

  /** For a caller that runs its own transaction (the Excel sync): collect here, then `announceReleases` after it commits. */
  trackReleases(tx: Prisma.TransactionClient): ReleasedWithQm[] {
    const list: ReleasedWithQm[] = [];
    this.releases.set(tx, list);
    return list;
  }

  private async returning<T>(actor: AuthUser, run: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout: number; maxWait: number }): Promise<T> {
    let released: ReleasedWithQm[] = [];
    const result = await this.prisma.$transaction(async (tx) => {
      released = this.trackReleases(tx);
      return run(tx);
    }, options);
    await this.announceReleases(released, actor);
    return result;
  }

  /** One notification per action, however many soldiers it released: crediting everyone must not send 40. */
  async announceReleases(released: ReleasedWithQm[], actor: AuthUser): Promise<void> {
    const unique = [...new Map(released.map((r) => [r.soldierId, r])).values()];
    const first = unique[0];
    if (!first) return;
    const names = await this.companies.nameByCode();
    const who = (r: ReleasedWithQm): string => `${r.name} (${names.get(r.company) ?? r.company})`;
    const body =
      unique.length === 1
        ? `${who(first)} זוכה בנשקיה אבל עדיין מחזיק ציוד אפסנאות: ${first.kinds} סוגים.`
        : `${unique.length} חיילים זוכו בנשקיה ועדיין מחזיקים ציוד אפסנאות: ${unique.slice(0, 5).map(who).join(', ')}${unique.length > 5 ? '…' : ''}`;
    await this.notifications.notify({
      type: 'QM_RETURN_OVERRIDE',
      audience: ['quartermaster', 'admins'],
      title: 'זוכה בנשקיה עם ציוד אפסנאות פתוח',
      body,
      url: '/quartermaster/soldiers',
      exceptUserId: actor.id,
    });
  }

  async findAll(query: QuerySignaturesDto): Promise<Paginated<unknown>> {
    const where: Prisma.SignatureWhereInput = {
      ...(query.includeReturned ? {} : { returnedAt: null }),
      ...(query.itemId ? { itemId: query.itemId } : {}),
      ...(query.itemIds?.length ? { itemId: { in: query.itemIds } } : {}),
      ...(query.soldierId ? { soldierId: query.soldierId } : {}),
      ...(query.company ? { soldier: { company: query.company } } : {}),
      ...(query.q ? { OR: searchClauses(query.q) } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.signature.findMany({
        where,
        include: {
          soldier: true,
          item: true,
          itemInstance: true,
          ifsunRecords: { where: { status: 'STORED' }, select: { id: true, quantity: true, storedAt: true } },
        },
        orderBy: [{ signedAt: 'desc' }],
        skip: query.skip ?? 0,
        take: query.take ?? 50,
      }),
      this.prisma.signature.count({ where }),
    ]);
    return { rows, total };
  }

  /**
   * חתימות grouped by soldier — one row per person, not per item.
   *
   * Once a handover is a rifle plus five magazines, a sling and a cleaning
   * kit, a flat list of signatures is five rows for one event and thousands
   * overall. The question the screen answers is "who holds what", and that is
   * one row per soldier with their items underneath.
   */
  async holders(query: QuerySignaturesDto): Promise<Paginated<unknown>> {
    // Holding an item means holding it now: only open signatures count. With several items, `any` needs one of them
    // and `all` needs each of them (one open signature per item), so "who has a נגב and a מאג" is a real question.
    const wanted = [...new Set([...(query.itemId ? [query.itemId] : []), ...(query.itemIds ?? [])])];
    const holding = (itemId: string): Prisma.SoldierWhereInput => ({ signatures: { some: { returnedAt: null, itemId } } });
    const where: Prisma.SoldierWhereInput = {
      AND: [
        { signatures: { some: { returnedAt: null } } },
        ...(wanted.length === 0 ? [] : query.match === 'all' ? wanted.map(holding) : [{ OR: wanted.map(holding) }]),
        ...(query.company ? [{ company: query.company }] : []),
        ...(query.q ? [{ OR: soldierClauses(query.q) }] : []),
      ],
    };

    const [soldiers, total] = await Promise.all([
      this.prisma.soldier.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: query.skip ?? 0,
        take: query.take ?? 50,
        include: {
          signatures: {
            where: { returnedAt: null },
            include: {
              item: true,
              itemInstance: true,
              ifsunRecords: { where: { status: 'STORED' }, select: { id: true, quantity: true, storedAt: true } },
            },
            orderBy: [{ signedAt: 'desc' }],
          },
          issueForms: {
            orderBy: { signedAt: 'desc' },
            select: { id: true, formNo: true, signedAt: true },
          },
        },
      }),
      this.prisma.soldier.count({ where }),
    ]);

    // How many kinds of אפסנאות equipment each still holds (0 while the module is off), so the screen can warn before a
    // return. The armory is told that he is not clear, never what he holds.
    const qm = await qmKindsHeld(this.prisma, this.modules, soldiers.map((s) => s.id));

    return {
      rows: soldiers.map((s) => ({
        id: s.id,
        qmKinds: qm.get(s.id) ?? 0,
        firstName: s.firstName,
        lastName: s.lastName,
        personalNumber: s.personalNumber,
        phone: s.phone,
        receiptNo: s.receiptNo,
        company: s.company,
        itemCount: s.signatures.length,
        needsAttention: s.signatures.some((sig) => sig.needsAttention),
        signatures: s.signatures,
        forms: s.issueForms,
      })),
      total,
    };
  }

  /**
   * ניפוק — signs an item to a soldier.
   *
   * The signature and its `movements` audit row are written in one transaction:
   * either both land or neither, so the log can never miss an issue. The acting
   * user comes from the JWT, never from the request body.
   */
  async issue(dto: IssueDto, actor: AuthUser): Promise<Signature> {
    const [soldier, item] = await Promise.all([
      this.prisma.soldier.findUnique({ where: { id: dto.soldierId } }),
      this.prisma.item.findUnique({ where: { id: dto.itemId } }),
    ]);

    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    if (!soldier.isActive) throw new BadRequestException('החייל אינו פעיל');
    if (!item) throw new NotFoundException('הפריט אינו קיים');
    if (!item.isActive) throw new BadRequestException('הפריט אינו פעיל');
    if (item.category === 'KIT') throw new BadRequestException('פריט ערכה לא מנופק בעצמו — מנפקים את תכולתו');

    // A logistics user scoped to one company may only sign within it.
    if (actor.companyScope && soldier.company !== actor.companyScope) {
      throw new BadRequestException('אין לך הרשאה לחתום על חיילים מפלוגה זו');
    }

    // A weapon can only go to a soldier שלישות has marked מחויל for a
    // תעסוקה that is both ACTIVE and actually running today — status from a
    // previous taasuka doesn't carry over, and a planned-ahead-of-time one
    // doesn't count until it's actually started.
    if (item.category === 'WEAPON') {
      const activePeriod = await findOperationalServicePeriod(this.prisma);
      if (!activePeriod) {
        throw new BadRequestException('אין תעסוקה מבצעית פעילה כעת — לא ניתן לנפק נשק');
      }
      const enlistment = await this.prisma.soldierEnlistment.findUnique({
        where: { soldierId_servicePeriodId: { soldierId: soldier.id, servicePeriodId: activePeriod.id } },
      });
      if (!enlistment) {
        throw new BadRequestException(
          `${soldier.firstName} ${soldier.lastName} אינו מחויל לתקופת השרות הנוכחית — לא ניתן לנפק נשק`,
        );
      }
    }

    // An item flagged `isSerialized` MUST have a serial. An item not flagged
    // may still be given one — staff do track מסד on items the catalog calls
    // bulk, and refusing it only pushed the number into a free-text note. So
    // the route is chosen by whether a serial is present, with the flag
    // deciding only whether its absence is an error.
    return item.isSerialized || dto.serial?.trim()
      ? this.issueSerialized(dto, item, soldier, actor)
      : this.issueBulk(dto, item, soldier, actor);
  }

  private async issueSerialized(
    dto: IssueDto,
    item: { id: string; name: string; isSerialized: boolean },
    soldier: SoldierRef,
    actor: AuthUser,
  ): Promise<Signature> {
    // The strict rule: unlike the Excel import, the app refuses to create a
    // signature for a serialized item without a serial.
    const serial = dto.serial?.trim();
    if (!serial) {
      throw new BadRequestException(`הפריט "${item.name}" הוא פריט מסד — חובה להזין מסד`);
    }
    if (dto.quantity !== undefined && dto.quantity !== 1) {
      throw new BadRequestException('פריט מסד מנופק ביחידה אחת בכל חתימה');
    }

    let instance = await this.prisma.itemInstance.findUnique({
      where: { itemId_serial: { itemId: item.id, serial } },
      include: { signatures: { where: { returnedAt: null }, include: { soldier: true } } },
    });
    if (!instance) {
      // A מסד the register has not seen is recorded rather than rejected: refusing it would block real work to protect
      // a register that is incomplete. It is written down as held, not as new stock (`inStock: false`): issuing something
      // never raises מצבה. The one-active-holder index still applies the moment the serial is known.
      instance = {
        ...(await this.prisma.itemInstance.create({
          data: { itemId: item.id, serial, inStock: false },
        })),
        signatures: [],
      };
    }
    if (instance.status !== 'OK') {
      throw new BadRequestException(`מסד "${serial}" מסומן כ"${instance.status}" ולא ניתן לניפוק`);
    }

    const existing = instance.signatures[0];
    if (existing) {
      const holder = `${existing.soldier.firstName} ${existing.soldier.lastName}`;
      throw new ConflictException(`מסד "${serial}" חתום כבר על ${holder}`);
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const signature = await tx.signature.create({
          data: {
            soldierId: soldier.id,
            itemId: item.id,
            itemInstanceId: instance.id,
            quantity: 1,
            receiptNo: dto.receiptNo ?? null,
            notes: dto.notes ?? null,
            signedByUserId: actor.id,
          },
        });

        await tx.movement.create({
          data: {
            action: 'ISSUE',
            soldierId: soldier.id,
            soldierNameSnapshot: `${soldier.firstName} ${soldier.lastName}`,
            companySnapshot: soldier.company,
            itemId: item.id,
            itemNameSnapshot: item.name,
            serialSnapshot: serial,
            quantity: 1,
            receiptNo: dto.receiptNo ?? null,
            performedByUserId: actor.id,
            performedByNameSnapshot: actor.displayName,
            notes: dto.notes ?? null,
            signatureId: signature.id,
          },
        });

        return signature;
      });
    } catch (e) {
      // The partial unique index is the real guarantee; this converts a race
      // between two concurrent issues into a clear message.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === UNIQUE_VIOLATION) {
        throw new ConflictException(`מסד "${serial}" נחתם על חייל אחר בו זמנית. נסה שוב.`);
      }
      throw e;
    }
  }

  private async issueBulk(
    dto: IssueDto,
    item: { id: string; name: string },
    soldier: SoldierRef,
    actor: AuthUser,
  ): Promise<Signature> {
    const quantity = dto.quantity ?? 1;

    return this.prisma.$transaction(async (tx) => {
      // One open signature per soldier+item; signing more increments it, which
      // matches how the Excel counts non-serialized items.
      const existing = await tx.signature.findFirst({
        where: { soldierId: soldier.id, itemId: item.id, returnedAt: null },
      });

      const signature = existing
        ? await tx.signature.update({
            where: { id: existing.id },
            data: {
              quantity: { increment: quantity },
              ...(dto.receiptNo ? { receiptNo: dto.receiptNo } : {}),
            },
          })
        : await tx.signature.create({
            data: {
              soldierId: soldier.id,
              itemId: item.id,
              quantity,
              receiptNo: dto.receiptNo ?? null,
              notes: dto.notes ?? null,
              signedByUserId: actor.id,
            },
          });

      await tx.movement.create({
        data: {
          action: 'ISSUE',
          soldierId: soldier.id,
          soldierNameSnapshot: `${soldier.firstName} ${soldier.lastName}`,
          companySnapshot: soldier.company,
          itemId: item.id,
          itemNameSnapshot: item.name,
          quantity,
          receiptNo: dto.receiptNo ?? null,
          performedByUserId: actor.id,
          performedByNameSnapshot: actor.displayName,
          notes: dto.notes ?? null,
          signatureId: signature.id,
        },
      });

      return signature;
    });
  }

  /**
   * זיכוי — returns an item.
   *
   * A serialized item is returned whole. A non-serialized one may be returned
   * partially, which decrements the quantity and leaves the signature open.
   */
  async return(signatureId: string, dto: ReturnDto, actor: AuthUser): Promise<Signature> {
    return this.returning(actor, (tx) => this.returnOne(tx, signatureId, dto, actor));
  }

  /**
   * Everything a soldier holds, credited in one transaction: if any signature cannot be returned (stored units the
   * operator did not confirm, the אפסנאות hold-back) nothing is returned, so a failure never leaves him half-cleared.
   */
  async returnAllOfSoldier(soldierId: string, dto: ReturnDto, actor: AuthUser): Promise<{ returned: number }> {
    return this.returning(actor, async (tx) => {
      const open = await tx.signature.findMany({ where: { soldierId, returnedAt: null }, orderBy: { signedAt: 'asc' }, select: { id: true } });
      if (open.length === 0) throw new NotFoundException('אין לחייל ציוד חתום');
      for (const s of open) await this.returnOne(tx, s.id, { ...dto, quantity: undefined }, actor);
      return { returned: open.length };
    });
  }

  /**
   * Several lines of one soldier's equipment credited in one transaction (an item with the kit pieces that went
   * with it): if one cannot be returned, none are, so the kit is never left half-credited.
   */
  async returnMany(dto: ReturnManyDto, actor: AuthUser): Promise<{ returned: number }> {
    const ids = dto.lines.map((l) => l.id);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('אותה חתימה מופיעה פעמיים');
    return this.returning(actor, async (tx) => {
      for (const line of dto.lines) {
        await this.returnOne(tx, line.id, { quantity: line.quantity, notes: dto.notes, qmOverrideReason: dto.qmOverrideReason }, actor);
      }
      return { returned: dto.lines.length };
    });
  }

  private async returnOne(tx: Prisma.TransactionClient, signatureId: string, dto: ReturnDto, actor: AuthUser): Promise<Signature> {
    const signature = await tx.signature.findUnique({
      where: { id: signatureId },
      include: { soldier: true, item: true, itemInstance: true },
    });
    if (!signature) throw new NotFoundException('החתימה אינה קיימת');
    if (signature.returnedAt) throw new BadRequestException('החתימה זוכתה כבר');

    if (actor.companyScope && signature.soldier.company !== actor.companyScope) {
      throw new BadRequestException('אין לך הרשאה לזכות חיילים מפלוגה זו');
    }

    const isSerialized = signature.itemInstanceId !== null;
    const stored = await storedQtyForSignature(tx, signature.id);
    const creditStored = stored > 0 && dto.includeStored === true;
    const returnQty = creditStored ? signature.quantity : (dto.quantity ?? signature.quantity - stored);
    if (stored > 0 && !creditStored && (returnQty < 1 || returnQty > signature.quantity - stored)) {
      // Crediting a stored unit here would leave the אפסון record pointing at nothing;
      // it is credited from the אפסון screen, which closes the record too.
      throw new BadRequestException('הפריט מאופסן — יש לזכות אותו ממסך האפסון');
    }

    if (isSerialized && returnQty !== 1) {
      throw new BadRequestException('פריט מסד מזוכה ביחידה אחת');
    }
    if (returnQty > signature.quantity) {
      throw new BadRequestException(
        `לא ניתן לזכות ${returnQty} יחידות — חתומות ${signature.quantity} בלבד`,
      );
    }

    const override = dto.qmOverrideReason?.trim();
    if (override && actor.role !== 'admin') throw new ForbiddenException('רק מנהל יכול לעקוף את החסימה');
    if (creditStored) {
      // Closed first, so the return below no longer sees these units as stored. The operator confirmed it.
      await tx.ifsunRecord.updateMany({
        where: { signatureId: signature.id, status: 'STORED' },
        data: { status: 'CREDITED', closedAt: new Date(), closedByName: actor.displayName, closeNotes: 'זוכה יחד עם יתר הציוד' },
      });
    }
    // The movement says it came out of אפסון, so דוח תנועות does not show a bare זיכוי for a unit that sat on the shelf.
    const notes = creditStored ? [dto.notes, 'זוכה מאפסון'].filter(Boolean).join(' · ') : (dto.notes ?? null);
    return this.applyReturn(tx, signature, returnQty, notes, actor, override);
  }

  /**
   * What crediting everyone would do, so the admin sees the size of it before typing the phrase. Units sitting in
   * אפסון are not counted: they stay on the soldier's name (that screen credits them).
   */
  async returnEveryonePreview(): Promise<{ signatures: number; soldiers: number; units: number; skippedStored: number; withQuartermaster: number }> {
    const open = await this.openForBulk(this.prisma);
    const soldierIds = [...new Set(open.map((o) => o.signature.soldierId))];
    const qm = await qmKindsHeld(this.prisma, this.modules, soldierIds);
    const ready = open.filter((o) => o.qty > 0);
    return {
      signatures: ready.length,
      soldiers: new Set(ready.map((o) => o.signature.soldierId)).size,
      units: ready.reduce((n, o) => n + o.qty, 0),
      skippedStored: open.filter((o) => o.stored > 0).length,
      withQuartermaster: soldierIds.filter((id) => (qm.get(id) ?? 0) > 0).length,
    };
  }

  /**
   * Credit every open armory signature of the battalion, for the end of a period or a clean start. Each one goes
   * through the same `applyReturn` as a single credit (same movement row, same rules), all in one transaction so it
   * is everything or nothing. The admin's reason doubles as the override for the אפסנאות hold-back: choosing to
   * credit everyone is choosing to let soldiers be clear in the armory while אפסנאות still has equipment on them.
   */
  async returnEveryone(dto: ReturnEveryoneDto, actor: AuthUser): Promise<{ signatures: number; soldiers: number }> {
    if (actor.role !== 'admin') throw new ForbiddenException('רק מנהל יכול לזכות את כולם');
    if (dto.confirm.trim() !== RETURN_EVERYONE_PHRASE) throw new BadRequestException(`כדי לזכות את כולם יש להקליד: ${RETURN_EVERYONE_PHRASE}`);
    const reason = dto.reason.trim();
    const done = await this.returning(
      actor,
      async (tx) => {
        const ready = (await this.openForBulk(tx)).filter((o) => o.qty > 0);
        for (const o of ready) await this.applyReturn(tx, o.signature, o.qty, `זיכוי המוני: ${reason}`, actor, reason);
        return ready;
      },
      { timeout: 300_000, maxWait: 30_000 },
    );
    const result = { signatures: done.length, soldiers: new Set(done.map((o) => o.signature.soldierId)).size };
    await this.events.record(SecurityEventType.ARMORY_RETURN_EVERYONE, {
      actorUserId: actor.id,
      detail: `${JSON.stringify(result)}; ${reason}`.slice(0, 500),
    });
    return result;
  }

  /** Every open signature with what could be credited now: its quantity less what sits in אפסון. */
  private async openForBulk(db: Prisma.TransactionClient | PrismaService) {
    const signatures = await db.signature.findMany({
      where: { returnedAt: null },
      include: { soldier: true, item: true, itemInstance: true },
      orderBy: { signedAt: 'asc' },
    });
    const stored = await db.ifsunRecord.groupBy({
      by: ['signatureId'],
      where: { status: 'STORED' },
      _sum: { quantity: true },
    });
    const storedBy = new Map(stored.map((r) => [r.signatureId, r._sum.quantity ?? 0]));
    return signatures.map((signature) => {
      const held = storedBy.get(signature.id) ?? 0;
      return { signature, stored: held, qty: signature.quantity - held };
    });
  }

  /** זיכוי from inside another transaction (the אפסון screen's credit) — same rules, same movement row. */
  async returnInTx(
    tx: Prisma.TransactionClient,
    signatureId: string,
    quantity: number,
    notes: string,
    actor: AuthUser,
    qmOverrideReason?: string,
  ): Promise<Signature> {
    const signature = await tx.signature.findUnique({
      where: { id: signatureId },
      include: { soldier: true, item: true, itemInstance: true },
    });
    if (!signature || signature.returnedAt) throw new NotFoundException('החתימה אינה פעילה');
    return this.applyReturn(tx, signature, quantity, notes, actor, qmOverrideReason);
  }

  private async applyReturn(
    tx: Prisma.TransactionClient,
    signature: Signature & { soldier: Soldier; item: Item; itemInstance: ItemInstance | null },
    returnQty: number,
    notes: string | null,
    actor: AuthUser,
    qmOverrideReason?: string,
  ): Promise<Signature> {
    const isSerialized = signature.itemInstanceId !== null;
    const isPartial = !isSerialized && returnQty < signature.quantity;

    // He may hand back a weapon or part of his equipment, but he may not leave the armory clear while אפסנאות still has
    // equipment on his name: that is returned first. Only the last thing out is held back, and an admin may let it
    // through with a reason, which is written into the movement and the security log.
    let overrideNote: string | null = null;
    if (wouldClearArmory(await tx.signature.count({ where: { soldierId: signature.soldierId, returnedAt: null, id: { not: signature.id } } }), isPartial)) {
      const kinds = (await qmKindsHeld(tx, this.modules, [signature.soldierId])).get(signature.soldierId) ?? 0;
      if (kinds > 0) {
        if (!qmOverrideReason) {
          throw new ConflictException({
            statusCode: 409,
            code: 'QM_OPEN_EQUIPMENT',
            kinds,
            message: `לחייל יש ציוד אפסנאות פתוח (${kinds} סוגים), ולכן אי אפשר להשאיר אותו בלי ציוד בנשקייה. יש להחזיר קודם את ציוד האפסנאות`,
          });
        }
        overrideNote = `עקיפת חסימת אפסנאות (${kinds} סוגים פתוחים): ${qmOverrideReason}`;
        await this.events.record(SecurityEventType.QM_RETURN_OVERRIDE, {
          actorUserId: actor.id,
          detail: `soldier ${signature.soldierId}; ${kinds} kinds; ${qmOverrideReason}`.slice(0, 500),
        });
        this.releases.get(tx)?.push({
          soldierId: signature.soldierId,
          name: `${signature.soldier.firstName} ${signature.soldier.lastName}`,
          company: signature.soldier.company,
          kinds,
        });
      }
    }

    const updated = isPartial
      ? await tx.signature.update({
          where: { id: signature.id },
          data: { quantity: { decrement: returnQty } },
        })
      : await tx.signature.update({
          where: { id: signature.id },
          data: { returnedAt: new Date(), returnedByUserId: actor.id },
        });

    await tx.movement.create({
      data: {
        action: 'RETURN',
        soldierId: signature.soldierId,
        soldierNameSnapshot: `${signature.soldier.firstName} ${signature.soldier.lastName}`,
        companySnapshot: signature.soldier.company,
        itemId: signature.itemId,
        itemNameSnapshot: signature.item.name,
        serialSnapshot: signature.itemInstance?.serial ?? null,
        quantity: returnQty,
        receiptNo: signature.receiptNo,
        performedByUserId: actor.id,
        performedByNameSnapshot: actor.displayName,
        notes: [notes, overrideNote].filter(Boolean).join(' · ') || null,
        signatureId: signature.id,
      },
    });

    return updated;
  }
}
