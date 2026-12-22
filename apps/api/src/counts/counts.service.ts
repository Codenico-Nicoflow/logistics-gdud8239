import { NotificationsService } from '../notifications/notifications.service';
import { deadlineKey } from '../notifications/armory-deadlines.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CountShift } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MesakemService } from '../mesakem/mesakem.service';
import { addDaysIso } from '../common/israel-date';
import type { AuthUser } from '../auth/auth.types';
import type { SaveCountDto } from './dto/save-count.dto';
import { ITEM_ORDER } from '../common/item-order';
import { reopenOps } from './reopen-ops';
import { repairSerialsByItem, whereabouts } from '../allocations/compute-on-hand';

/**
 * The מסכם date whose figure a count verifies. A night is the evening of day D
 * plus the morning after (D+1), and both sign the number entered at the end of
 * D — מסכם for D+1 is still empty when the morning count is done.
 */
export function figureDateFor(sessionDate: string, shift: CountShift): string {
  return shift === 'MORNING' ? addDaysIso(sessionDate, -1) : sessionDate;
}

const FIGURE_ORDER = ITEM_ORDER.map((o) => ({ item: o }));

export type CountSheetRow = {
  itemId: string;
  itemName: string;
  category: string;
  /** The day's בנשקייה figure from מסכם — read-only here, never typed twice. */
  nashkiyaQty: number | null;
  /** Total out with soldiers right now (מנופק), the same live figure as מסכם — shown beside בנשקייה, not signed. */
  issued: number;
  /** מצבה right now, live like `issued`: the sheet signs the בנשקייה figure and prints these two beside it for reference. */
  authorizedQty: number;
};

/**
 * `ספירת נשקיה` — the two-party sign-off on the day's already-entered מסכם
 * figure. Deliberately shows only `nashkiyaQty`: it used to also show
 * מצבה/מנופק/פער and take its own hand-typed count, but that duplicated what
 * מסכם already collects once a day. This screen's only job now is verifying
 * and signing that existing number, not re-deriving it.
 */
@Injectable()
export class CountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mesakem: MesakemService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * The מסכם day a count signs. Evening: its own date. Morning: the evening before — and when nobody entered
   * a מסכם that evening, the latest one entered before it, so the screen never opens empty while an earlier
   * figure exists (the sheet names the day it took, so the signers see which one it is).
   */
  private async figureDay(sessionDate: string, shift: CountShift): Promise<string> {
    const wanted = figureDateFor(sessionDate, shift);
    if (shift !== 'MORNING') return wanted;
    const latest = await this.prisma.dailySummaryLine.findFirst({
      where: { sessionDate: { lte: new Date(wanted) } },
      orderBy: { sessionDate: 'desc' },
      select: { sessionDate: true },
    });
    return latest ? latest.sessionDate.toISOString().slice(0, 10) : wanted;
  }

  /**
   * The sign-off sheet for a date and shift: every active item with the
   * day's מסכם figure next to it. Pre-filled from an existing session so the
   * signer details can be corrected before closing.
   *
   * The item list is exactly מסכם's, so whatever an admin removes from the
   * summary disappears from here too — one list, maintained once.
   */
  async sheet(sessionDate: string, shift: CountShift): Promise<{
    /** The מסכם day the figures come from — the day before for a morning count. */
    figureDate: string;
    session: {
      id: string;
      isClosed: boolean;
      /** The most recent admin cancellation of a closed count, if there was one. */
      lastReopen: { at: Date; by: string; reason: string } | null;
      /** מסכם was changed after this open count was last saved — the signers may be looking at stale numbers. */
      figuresChangedAfterStart: boolean;
    } | null;
    rows: CountSheetRow[];
    signers: {
      responsibleName: string | null;
      responsiblePn: string | null;
      responsibleRank: string | null;
      responsibleSignatureImage: string | null;
      officerName: string | null;
      officerPn: string | null;
      officerRank: string | null;
      officerSignatureImage: string | null;
    };
  }> {
    const date = new Date(sessionDate);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('תאריך לא תקין');

    const figureDay = await this.figureDay(sessionDate, shift);
    const repairSerials = await repairSerialsByItem(this.prisma);
    const [items, nashkiyaByItem, issuedByItem, lastFigureEdit, session] = await Promise.all([
      this.prisma.item.findMany({
        where: { isActive: true, inSummary: true },
        orderBy: ITEM_ORDER,
      }),
      this.mesakem.nashkiyaFor(figureDay),
      this.mesakem.issuedNow(),
      this.prisma.dailySummaryLine.aggregate({
        where: { sessionDate: new Date(figureDay) },
        _max: { updatedAt: true },
      }),
      this.prisma.countSession.findFirst({
        where: { sessionDate: date, shift },
        include: {
          reopens: {
            orderBy: { reopenedAt: 'desc' },
            take: 1,
            include: { reopenedBy: { select: { displayName: true } } },
          },
        },
      }),
    ]);

    const live: CountSheetRow[] = items.map((item) => ({
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      nashkiyaQty: nashkiyaByItem.get(item.id) ?? null,
      issued: issuedByItem.get(item.id) ?? 0,
      // Printed under the name מצבה, but it is בפועל (minus ימ״ח and repair), as on מסכם: the raw typed מצבה would disagree with the sheet the same people just signed.
      authorizedQty: whereabouts(item, repairSerials).onHandQty,
    }));
    const rows = session?.isClosed ? await this.signedRows(session.id, live) : live;
    const changedAt = lastFigureEdit._max.updatedAt;

    return {
      figureDate: figureDay,
      session: session
        ? {
            id: session.id,
            isClosed: session.isClosed,
            figuresChangedAfterStart: !session.isClosed && !!changedAt && changedAt > session.recordedAt,
            lastReopen: session.reopens[0]
              ? {
                  at: session.reopens[0].reopenedAt,
                  by: session.reopens[0].reopenedBy.displayName,
                  reason: session.reopens[0].reason,
                }
              : null,
          }
        : null,
      rows,
      signers: {
        responsibleName: session?.responsibleName ?? null,
        responsiblePn: session?.responsiblePn ?? null,
        responsibleRank: session?.responsibleRank ?? null,
        responsibleSignatureImage: session?.responsibleSignatureImage ?? null,
        officerName: session?.officerName ?? null,
        officerPn: session?.officerPn ?? null,
        officerRank: session?.officerRank ?? null,
        officerSignatureImage: session?.officerSignatureImage ?? null,
      },
    };
  }

  /**
   * Saves (or updates) the signer details for a session. Re-saving the same
   * date and shift replaces them, so a correction before closing doesn't
   * create a second session.
   */
  async save(dto: SaveCountDto, actor: AuthUser): Promise<{ id: string }> {
    const date = new Date(dto.sessionDate);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('תאריך לא תקין');

    const existing = await this.prisma.countSession.findFirst({
      where: { sessionDate: date, shift: dto.shift },
    });
    if (existing?.isClosed) {
      throw new BadRequestException('הספירה נסגרה ולא ניתן לשנות אותה');
    }

    const fields = {
      responsibleName: dto.responsibleName ?? null,
      responsiblePn: dto.responsiblePn ?? null,
      responsibleRank: dto.responsibleRank ?? null,
      officerName: dto.officerName ?? null,
      officerPn: dto.officerPn ?? null,
      officerRank: dto.officerRank ?? null,
      responsibleSignatureImage: dto.responsibleSignatureImage ?? null,
      officerSignatureImage: dto.officerSignatureImage ?? null,
      recordedByUserId: actor.id,
    };
    // (date, shift) is only unique within a battalion, so Prisma has no single-key `upsert` for it.
    const session = existing
      ? await this.prisma.countSession.update({ where: { id: existing.id }, data: { ...fields, recordedAt: new Date() } })
      : await this.prisma.countSession.create({ data: { sessionDate: date, shift: dto.shift, ...fields } });

    return { id: session.id };
  }

  /** A closed session's sheet, for printing — same rows as `sheet()`, pinned to what was actually signed rather than recomputed live. */
  async forPrint(id: string): Promise<{
    session: {
      sessionDate: Date;
      shift: CountShift;
      responsibleName: string | null;
      responsiblePn: string | null;
      responsibleRank: string | null;
      responsibleSignatureImage: string | null;
      officerName: string | null;
      officerPn: string | null;
      officerRank: string | null;
      officerSignatureImage: string | null;
    };
    rows: CountSheetRow[];
  }> {
    const session = await this.prisma.countSession.findUniqueOrThrow({ where: { id } });

    const figureDay = await this.figureDay(session.sessionDate.toISOString().slice(0, 10), session.shift);
    const repairSerials = await repairSerialsByItem(this.prisma);
    const [items, nashkiyaByItem, issuedByItem] = await Promise.all([
      this.prisma.item.findMany({ where: { isActive: true, inSummary: true }, orderBy: ITEM_ORDER }),
      this.mesakem.nashkiyaFor(figureDay),
      this.mesakem.issuedNow(),
    ]);

    const live: CountSheetRow[] = items.map((item) => ({
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      nashkiyaQty: nashkiyaByItem.get(item.id) ?? null,
      issued: issuedByItem.get(item.id) ?? 0,
      // Printed under the name מצבה, but it is בפועל (minus ימ״ח and repair), as on מסכם: the raw typed מצבה would disagree with the sheet the same people just signed.
      authorizedQty: whereabouts(item, repairSerials).onHandQty,
    }));
    const rows = session.isClosed ? await this.signedRows(session.id, live) : live;

    return {
      session: {
        sessionDate: session.sessionDate,
        shift: session.shift,
        responsibleName: session.responsibleName,
        responsiblePn: session.responsiblePn,
        responsibleRank: session.responsibleRank,
        responsibleSignatureImage: session.responsibleSignatureImage,
        officerName: session.officerName,
        officerPn: session.officerPn,
        officerRank: session.officerRank,
        officerSignatureImage: session.officerSignatureImage,
      },
      rows,
    };
  }

  /**
   * Closing freezes a sign-off so it cannot drift afterwards. Both signers'
   * full details are required at this point — the fields stay optional on
   * every earlier `save()` so progress can be kept before either party is
   * present, but a closed sheet without a name, מ.א., דרגה and drawn
   * signature for both sides is not actually a signed document.
   */
  async close(id: string): Promise<{ id: string; isClosed: boolean }> {
    const session = await this.prisma.countSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException('הספירה אינה קיימת');

    const missing =
      !session.responsibleName?.trim() ||
      !session.responsiblePn?.trim() ||
      !session.responsibleRank?.trim() ||
      !session.responsibleSignatureImage ||
      !session.officerName?.trim() ||
      !session.officerPn?.trim() ||
      !session.officerRank?.trim() ||
      !session.officerSignatureImage;
    if (missing) {
      throw new BadRequestException('יש למלא שם, מ.א., דרגה ולהחתים את שני הצדדים לפני סגירת הספירה');
    }

    // Freeze the figures being signed: a later מסכם correction must not
    // rewrite a sheet two people have already signed.
    const day = await this.figureDay(session.sessionDate.toISOString().slice(0, 10), session.shift);
    const [items, figures] = await Promise.all([
      this.prisma.item.findMany({ where: { isActive: true, inSummary: true } }),
      this.mesakem.nashkiyaFor(day),
    ]);
    const [, , updated] = await this.prisma.$transaction([
      this.prisma.countSessionFigure.deleteMany({ where: { countSessionId: id } }),
      this.prisma.countSessionFigure.createMany({
        data: items.map((item) => ({
          countSessionId: id,
          itemId: item.id,
          itemName: item.name,
          category: item.category,
          nashkiyaQty: figures.get(item.id) ?? null,
        })),
      }),
      this.prisma.countSession.update({ where: { id }, data: { isClosed: true } }),
    ]);
    await this.notifications.resolve(
      session.shift === 'EVENING' ? 'EVENING_COUNT_OPEN' : 'MORNING_COUNT_OPEN',
      deadlineKey.count(session.shift, session.sessionDate.toISOString().slice(0, 10)),
    );
    return { id: updated.id, isClosed: updated.isClosed };
  }

  /**
   * What a closed count signed. Counts closed before figures were frozen have
   * none stored, so they fall back to the live numbers rather than showing an
   * empty sheet.
   */
  private async signedRows(sessionId: string, fallback: CountSheetRow[]): Promise<CountSheetRow[]> {
    const stored = await this.prisma.countSessionFigure.findMany({
      where: { countSessionId: sessionId },
      orderBy: FIGURE_ORDER,
    });
    if (stored.length === 0) return fallback;
    // Only the בנשקייה figure is frozen at signing; מנופק and מצבה are live, as they are on מסכם.
    const liveById = new Map(fallback.map((r) => [r.itemId, r]));
    return stored.map((f) => ({
      itemId: f.itemId,
      itemName: f.itemName,
      category: f.category,
      nashkiyaQty: f.nashkiyaQty,
      issued: liveById.get(f.itemId)?.issued ?? 0,
      authorizedQty: liveById.get(f.itemId)?.authorizedQty ?? 0,
    }));
  }

  /**
   * Admin-only undo of a closed count, for when someone closed it by mistake.
   *
   * Both signatures are cleared: the people signed a sheet that is about to be
   * changed, so a signature on the corrected version has to be given again.
   * Names, מ.א. and דרגה stay so they need not be retyped. The act itself is
   * recorded — who, when, and the reason — so the history stays honest.
   */
  async reopen(id: string, reason: string, actor: AuthUser): Promise<{ id: string; isClosed: boolean }> {
    const session = await this.prisma.countSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException('הספירה אינה קיימת');
    if (!session.isClosed) throw new BadRequestException('הספירה אינה סגורה');

    await this.prisma.$transaction(reopenOps(this.prisma, id, actor.id, reason.trim()));
    return { id, isClosed: false };
  }

  /**
   * Erases a count. Only one that is not closed: a signed sheet must first be
   * cancelled (reopen), so the paper trail shows it was closed and then undone
   * before it disappeared. The deletion row outlives the session.
   */
  async remove(id: string, reason: string, actor: AuthUser): Promise<{ id: string }> {
    const session = await this.prisma.countSession.findUnique({ where: { id } });
    if (!session) throw new NotFoundException('הספירה אינה קיימת');
    if (session.isClosed) throw new BadRequestException('יש לבטל את סגירת הספירה לפני מחיקתה');

    await this.prisma.$transaction([
      this.prisma.countSessionDeletion.create({
        data: {
          sessionDate: session.sessionDate,
          shift: session.shift,
          responsibleName: session.responsibleName,
          officerName: session.officerName,
          deletedByName: actor.displayName,
          reason: reason.trim(),
        },
      }),
      this.prisma.countSession.delete({ where: { id } }),
    ]);
    return { id };
  }

  /** Recent sessions, for picking a date to review. */
  recent(limit = 30) {
    return this.prisma.countSession.findMany({
      orderBy: [{ sessionDate: 'desc' }, { shift: 'asc' }],
      take: limit,
      include: {
        recordedBy: { select: { displayName: true } },
      },
    });
  }
}
