import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityEventsService, SecurityEventType } from '../security-events/security-events.service';

/** What the admin types to confirm. Said out loud in the screen, so it is a decision and not a click. */
export const RESET_PHRASE = 'מחק הכל';

export type QmCounts = {
  items: number;
  forms: number;
  movements: number;
  counts: number;
  holdings: number;
  rasaps: number;
};

/**
 * Starting the אפסנאות over, for the time it is still being set up: a wrong import, a test file. It erases every אפסנאות
 * row of this battalion and nothing else (not the soldiers, the companies, the users or the armory). The tables are
 * append-only and stay so: the only thing that may delete from them is one database function (see the migration), which
 * this calls, so there is no other way in and no raw deletes here. Recorded in the security log with what it removed.
 */
@Injectable()
export class QmResetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
  ) {}

  /** What a reset would erase, so the person sees it before typing the word. */
  async preview(): Promise<QmCounts> {
    const [items, forms, movements, counts, holdings, rasaps] = await Promise.all([
      this.prisma.qmItem.count(),
      this.prisma.qmForm.count(),
      this.prisma.qmMovement.count(),
      this.prisma.qmCount.count(),
      this.prisma.qmHolding.count(),
      this.prisma.qmCompanyRasap.count(),
    ]);
    return { items, forms, movements, counts, holdings, rasaps };
  }

  async reset(confirm: string, actor: AuthUser): Promise<Record<string, number>> {
    if (confirm.trim() !== RESET_PHRASE) throw new BadRequestException(`כדי לאפס יש להקליד: ${RESET_PHRASE}`);
    const rows = await this.prisma.$queryRaw<{ result: Record<string, number> }[]>`SELECT qm_reset_battalion_data() AS result`;
    const removed = rows[0]?.result ?? {};
    await this.events.record(SecurityEventType.QM_RESET, { actorUserId: actor.id, detail: JSON.stringify(removed) });
    return removed;
  }
}
