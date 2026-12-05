import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../auth/auth.types';
import { syncAuthorizedQty } from '../items/sync-authorized-qty';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityEventsService, SecurityEventType } from '../security-events/security-events.service';
import { SignaturesService } from '../signatures/signatures.service';
import { SnapshotsService } from '../snapshots/snapshots.service';
import { parseArmorySheet, type ParsedSheet } from './parse-sheet';
import { issueKey, planSync, type SyncOps, type SyncOptions, type SyncPlan, type SyncState } from './plan-sync';

/** An .xlsx is a zip file: it starts with these two bytes. Anything else is refused before a parser sees it. */
const ZIP_MAGIC = [0x50, 0x4b];
const UNIQUE_VIOLATION = 'P2002';
/** The word that must be typed when a sync would take back a large share of what is held. */
export const SYNC_PHRASE = 'סנכרון';
/** Marks the movements this import writes, so a later import knows which items the file already owns. */
const IMPORT_NOTE = 'ייבוא מאקסל';
const SYNC_NOTE = 'סנכרון מאקסל';

/** Tells the screen that only re-previewing is needed; every other refusal is shown as it is written. */
const STALE_PLAN = 'ARMORY_IMPORT_STALE';

type Db = Prisma.TransactionClient | PrismaService;

/** The name of the unique rule a write broke, as the driver reports it. */
function uniqueRuleOf(e: Prisma.PrismaClientKnownRequestError): string {
  const meta = e.meta as { driverAdapterError?: { cause?: { constraint?: { index?: string; fields?: string[] } } } } | undefined;
  const constraint = meta?.driverAdapterError?.cause?.constraint;
  return constraint?.index ?? constraint?.fields?.join(', ') ?? 'לא ידוע';
}

export type SyncResult = { soldiersCreated: number; added: number; returned: number; receipts: number; flagged: number; review: number };
export type SyncPreview = { plan: SyncPlan; fingerprint: string };

function fingerprintOf(ops: SyncOps): string {
  return createHash('sha256').update(JSON.stringify(ops)).digest('hex');
}

/**
 * Makes the armory's holdings match the צלמ sheet, for the items the sheet covers. `preview` shows exactly what would be
 * added and taken back; `commit` does that and only that: it replans inside the transaction and refuses if the plan is
 * no longer the one that was previewed (someone signed or returned something meanwhile). Everything goes through the
 * same movement rows as a hand issue or credit, so history stays complete, and a snapshot is taken first.
 *
 * Uploading a new file later is the same operation: what the file no longer shows is credited, what it shows anew is
 * issued, a מסד that moved is credited from one soldier and issued to the other.
 */
@Injectable()
export class ArmoryImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signatures: SignaturesService,
    private readonly snapshots: SnapshotsService,
    private readonly events: SecurityEventsService,
  ) {}

  async preview(file: Buffer, options: SyncOptions): Promise<SyncPreview> {
    const { plan, ops } = await this.planOf(this.prisma, await this.sheetOf(file), options);
    return { plan, fingerprint: fingerprintOf(ops) };
  }

  async commit(file: Buffer, actor: AuthUser, options: SyncOptions, expect: string, confirm: string | undefined): Promise<{ plan: SyncPlan; result: SyncResult }> {
    const sheet = await this.sheetOf(file);
    const first = await this.planOf(this.prisma, sheet, options);
    this.assertCommittable(first.plan, fingerprintOf(first.ops), expect, confirm);
    // The safety net comes before the first write; if it cannot be made, nothing is imported.
    try {
      await this.snapshots.create('pre_import', actor);
    } catch {
      throw new ConflictException('לא הצלחנו לשמור גיבוי לפני הייבוא, ולכן הוא לא בוצע');
    }

    let result: SyncResult;
    let plan: SyncPlan;
    try {
      ({ plan, result } = await this.prisma.$transaction(
        async (tx) => {
          const again = await this.planOf(tx, sheet, options);
          this.assertCommittable(again.plan, fingerprintOf(again.ops), expect, confirm);
          return { plan: again.plan, result: await this.apply(tx, again.ops, again.plan, actor) };
        },
        { timeout: 300_000, maxWait: 30_000 },
      ));
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === UNIQUE_VIOLATION) {
        // Not a stale preview: some value that must be unique already exists. Say which rule, so it can be fixed.
        throw new ConflictException(`הייבוא לא בוצע ולא נשמר כלום: ערך שחייב להיות ייחודי כבר קיים (${uniqueRuleOf(e)})`);
      }
      throw e;
    }
    await this.events.record(SecurityEventType.ARMORY_IMPORT_SYNC, {
      actorUserId: actor.id,
      detail: JSON.stringify(result).slice(0, 500),
    });
    return { plan, result };
  }

  private assertCommittable(plan: SyncPlan, fingerprint: string, expect: string, confirm: string | undefined): void {
    if (plan.problems.some((p) => p.level === 'blocking')) {
      throw new ConflictException({ message: 'יש בעיות שחוסמות את הייבוא. תקנו אותן ונסו שוב', plan });
    }
    if (fingerprint !== expect) {
      throw new ConflictException({ code: STALE_PLAN, message: 'המצב בנשקיה השתנה מאז התצוגה המקדימה. בדקו שוב לפני האישור', plan });
    }
    if (plan.needsPhrase && confirm?.trim() !== SYNC_PHRASE) {
      throw new BadRequestException(`הסנכרון מחזיר ${plan.returnShare.units} יחידות. כדי לאשר יש להקליד: ${SYNC_PHRASE}`);
    }
  }

  private async sheetOf(file: Buffer): Promise<ParsedSheet> {
    if (file.length < 4 || file[0] !== ZIP_MAGIC[0] || file[1] !== ZIP_MAGIC[1]) {
      throw new BadRequestException('הקובץ אינו קובץ אקסל (xlsx)');
    }
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(Uint8Array.from(file).buffer);
    } catch {
      throw new BadRequestException('לא הצלחנו לקרוא את הקובץ. ודאו שזה קובץ xlsx תקין');
    }
    let sheet: ParsedSheet | null;
    try {
      sheet = parseArmorySheet(wb);
    } catch (e) {
      throw new BadRequestException(e instanceof RangeError ? e.message : 'לא הצלחנו לקרוא את הגיליון');
    }
    if (!sheet) throw new BadRequestException('לא נמצא גיליון צלמ: נדרשות העמודות סוג, מסד, שם, שם משפחה');
    if (sheet.rows.length === 0) throw new BadRequestException('הגיליון ריק');
    return sheet;
  }

  private async planOf(db: Db, sheet: ParsedSheet, options: SyncOptions): Promise<{ plan: SyncPlan; ops: SyncOps }> {
    return planSync(sheet.rows, await this.stateOf(db), options, { sheetName: sheet.sheetName, hasReceiptColumn: sheet.hasReceiptColumn });
  }

  private async stateOf(db: Db): Promise<SyncState> {
    const [companies, items, soldiers, instances, open, stored, lastLog, imported, issueRows] = await Promise.all([
      db.company.findMany({ select: { code: true, name: true } }),
      db.item.findMany({ select: { id: true, name: true, aliases: true, isSerialized: true } }),
      db.soldier.findMany({ select: { id: true, firstName: true, lastName: true, personalNumber: true, company: true, isActive: true, receiptNo: true } }),
      db.itemInstance.findMany({ select: { id: true, itemId: true, serial: true, status: true } }),
      db.signature.findMany({
        where: { returnedAt: null },
        select: { id: true, soldierId: true, itemId: true, itemInstanceId: true, quantity: true, receiptNo: true, signedAt: true, itemInstance: { select: { serial: true } } },
      }),
      db.ifsunRecord.groupBy({ by: ['signatureId'], where: { status: 'STORED' }, _sum: { quantity: true } }),
      db.importLog.findFirst({ orderBy: { occurredAt: 'desc' }, select: { occurredAt: true } }),
      db.movement.findMany({
        where: { OR: [{ notes: { startsWith: IMPORT_NOTE } }, { notes: { startsWith: SYNC_NOTE } }], itemId: { not: null } },
        distinct: ['itemId'],
        select: { itemId: true },
      }),
      db.importIssue.findMany({
        where: { kind: { in: ['UNKNOWN_ITEM', 'DUPLICATE_SERIAL'] } },
        select: { id: true, kind: true, soldierId: true, itemId: true, serial: true, rawRow: true, resolvedAt: true },
      }),
    ]);
    const keyOfIssue = (i: (typeof issueRows)[number]): string => issueKey({ kind: i.kind, soldier: i.soldierId ?? '', itemId: i.itemId, serial: i.serial, raw: i.rawRow });
    const storedBy = new Map(stored.map((r) => [r.signatureId, r._sum.quantity ?? 0]));
    return {
      companies,
      items,
      soldiers,
      instances,
      open: open.map((s) => ({
        id: s.id,
        soldierId: s.soldierId,
        itemId: s.itemId,
        itemInstanceId: s.itemInstanceId,
        serial: s.itemInstance?.serial ?? null,
        quantity: s.quantity,
        stored: storedBy.get(s.id) ?? 0,
        receiptNo: s.receiptNo,
        signedAt: s.signedAt,
      })),
      lastImportAt: lastLog?.occurredAt ?? null,
      importedItemIds: imported.flatMap((m) => (m.itemId ? [m.itemId] : [])),
      openIssues: issueRows.filter((i) => !i.resolvedAt).map((i) => ({ id: i.id, key: keyOfIssue(i) })),
      resolvedIssueKeys: issueRows.filter((i) => i.resolvedAt).map(keyOfIssue),
    };
  }

  private async apply(tx: Prisma.TransactionClient, ops: SyncOps, plan: SyncPlan, actor: AuthUser): Promise<SyncResult> {
    const created = new Map<string, string>();
    for (const s of ops.newSoldiers) {
      const made = await tx.soldier.create({
        data: {
          firstName: s.firstName,
          lastName: s.lastName,
          company: s.company,
          ...(s.personalNumber ? { personalNumber: s.personalNumber } : {}),
          ...(s.phone ? { phone: s.phone } : {}),
          ...(s.receiptNo ? { receiptNo: s.receiptNo } : {}),
          notes: 'נוצר בייבוא הנשקיה מקובץ אקסל',
        },
      });
      created.set(s.key, made.id);
    }

    // Takes back first, so a מסד that moved from one soldier to another is free by the time it is issued.
    for (const r of ops.returns) {
      await this.signatures.returnInTx(tx, r.signatureId, r.quantity, SYNC_NOTE, actor, 'סנכרון הנשקיה מקובץ אקסל');
    }

    const soldiers = new Map<string, { id: string; firstName: string; lastName: string; company: string }>();
    const items = new Map<string, { id: string; name: string }>();
    const touched = new Set<string>();
    const issues: Prisma.ImportIssueCreateManyInput[] = [];
    for (const a of ops.adds) {
      const soldierId = 'id' in a.soldier ? a.soldier.id : created.get(a.soldier.key);
      if (!soldierId) throw new ConflictException('חייל חדש לא נוצר כראוי. הייבוא בוטל');
      let soldier = soldiers.get(soldierId);
      if (!soldier) {
        soldier = await tx.soldier.findUniqueOrThrow({ where: { id: soldierId }, select: { id: true, firstName: true, lastName: true, company: true } });
        soldiers.set(soldierId, soldier);
      }
      let item = items.get(a.itemId);
      if (!item) {
        item = await tx.item.findUniqueOrThrow({ where: { id: a.itemId }, select: { id: true, name: true } });
        items.set(a.itemId, item);
      }

      let itemInstanceId: string | null = null;
      if (a.serial) {
        const found = await tx.itemInstance.findUnique({ where: { itemId_serial: { itemId: a.itemId, serial: a.serial } } });
        const instance = found ?? (await tx.itemInstance.create({ data: { itemId: a.itemId, serial: a.serial } }));
        if (!found) touched.add(a.itemId);
        itemInstanceId = instance.id;
      }

      // A bulk item is one open signature per soldier and item: more units raise it, as a hand issue does.
      const open = !a.serial ? await tx.signature.findFirst({ where: { soldierId, itemId: a.itemId, itemInstanceId: null, returnedAt: null } }) : null;
      const signature = open
        ? await tx.signature.update({ where: { id: open.id }, data: { quantity: { increment: a.quantity }, ...(a.receiptNo ? { receiptNo: a.receiptNo } : {}), ...(a.flagged ? { needsAttention: true } : {}) } })
        : await tx.signature.create({
            data: { soldierId, itemId: a.itemId, itemInstanceId, quantity: a.quantity, receiptNo: a.receiptNo, notes: a.notes, needsAttention: a.flagged, signedByUserId: actor.id },
          });
      await tx.movement.create({
        data: {
          action: 'ISSUE',
          soldierId,
          soldierNameSnapshot: `${soldier.firstName} ${soldier.lastName}`,
          companySnapshot: soldier.company,
          itemId: a.itemId,
          itemNameSnapshot: item.name,
          serialSnapshot: a.serial,
          quantity: a.quantity,
          receiptNo: a.receiptNo,
          performedByUserId: actor.id,
          performedByNameSnapshot: actor.displayName,
          notes: [IMPORT_NOTE, a.notes].filter(Boolean).join(' · '),
          signatureId: signature.id,
        },
      });
      if (a.flagged) {
        issues.push({ kind: 'MISSING_SERIAL', rowNumber: a.rowNumber, rawRow: a.raw, detail: `פריט "${item.name}" דורש מסד, והשדה ריק באקסל`, signatureId: signature.id, soldierId, itemId: a.itemId });
      }
    }
    for (const i of ops.issues) {
      const soldierId = 'id' in i.soldier ? i.soldier.id : created.get(i.soldier.key);
      issues.push({ kind: i.kind, rowNumber: i.rowNumber, rawRow: i.raw, detail: i.detail, soldierId: soldierId ?? null, itemId: i.itemId, serial: i.serial, receiptNo: i.receiptNo });
    }
    if (ops.closeIssues.length > 0) {
      await tx.importIssue.updateMany({ where: { id: { in: ops.closeIssues }, resolvedAt: null }, data: { resolvedAt: new Date(), resolution: 'תוקן בקובץ שהועלה' } });
    }
    if (issues.length > 0) await tx.importIssue.createMany({ data: issues });
    for (const itemId of touched) await syncAuthorizedQty(tx, itemId);

    for (const r of ops.receipts) await tx.signature.update({ where: { id: r.signatureId }, data: { receiptNo: r.receiptNo } });

    const result: SyncResult = {
      soldiersCreated: ops.newSoldiers.length,
      added: plan.totals.adds,
      returned: plan.totals.returns,
      receipts: ops.receipts.length,
      flagged: ops.adds.filter((a) => a.flagged).reduce((n, a) => n + a.quantity, 0),
      review: ops.issues.length,
    };
    await tx.importLog.create({
      data: {
        totalRows: plan.totals.rows,
        signatures: ops.adds.length,
        soldiers: ops.newSoldiers.length,
        flagged: ops.adds.filter((a) => a.flagged).reduce((n, a) => n + a.quantity, 0),
        issues: issues.length,
        performedByUserId: actor.id,
        performedByNameSnapshot: actor.displayName,
        notes: `סנכרון נשקיה: נוספו ${result.added}, הוחזרו ${result.returned}, קבלות ${result.receipts}`,
      },
    });
    return result;
  }
}
