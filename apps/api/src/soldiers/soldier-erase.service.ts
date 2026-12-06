import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { SecurityEventsService, SecurityEventType } from '../security-events/security-events.service';

/** What the admin types to confirm. Said out loud in the screen, so it is a decision and not a click. */
export const ERASE_PHRASE = 'מחק לצמיתות';

export type EraseCounts = {
  forms: number;
  movements: number;
  signatures: number;
  stored: number;
  qmForms: number;
  qmMovements: number;
};

/**
 * Erasing a soldier with his whole history: forms, movements, signatures, אפסון and אפסנאות records. The history tables
 * are append-only and stay so: the only thing that may delete from them is one database function (see the migration),
 * which this calls, so there is no other way in and no raw deletes here. Refused while he still holds equipment (it
 * would vanish from the books instead of coming back). Recorded in the security log with what it removed.
 */
@Injectable()
export class SoldierEraseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
  ) {}

  /** What an erase would remove, so the person sees it before typing the phrase. */
  async preview(id: string): Promise<{ name: string; counts: EraseCounts; holdsEquipment: boolean }> {
    const soldier = await this.prisma.soldier.findUnique({ where: { id } });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    const [forms, movements, signatures, stored, qmForms, qmMovements, open, qmHeld] = await Promise.all([
      this.prisma.issueForm.count({ where: { soldierId: id } }),
      this.prisma.movement.count({ where: { soldierId: id } }),
      this.prisma.signature.count({ where: { soldierId: id } }),
      this.prisma.ifsunRecord.count({ where: { soldierId: id } }),
      this.prisma.qmForm.count({ where: { soldierId: id } }),
      this.prisma.qmMovement.count({ where: { soldierId: id } }),
      this.prisma.signature.count({ where: { soldierId: id, returnedAt: null } }),
      this.prisma.qmHolding.count({ where: { soldierId: id, quantity: { gt: 0 } } }),
    ]);
    return {
      name: `${soldier.firstName} ${soldier.lastName}`,
      counts: { forms, movements, signatures, stored, qmForms, qmMovements },
      holdsEquipment: open > 0 || qmHeld > 0,
    };
  }

  async erase(id: string, confirm: string, actor: AuthUser): Promise<EraseCounts> {
    if (confirm.trim() !== ERASE_PHRASE) throw new BadRequestException(`כדי למחוק יש להקליד: ${ERASE_PHRASE}`);
    const { name, holdsEquipment } = await this.preview(id);
    if (holdsEquipment) {
      throw new ConflictException(`${name} עדיין מחזיק ציוד. יש לזכות אותו קודם, אחרת הציוד ייעלם מהספרים.`);
    }
    let removed: EraseCounts;
    try {
      const rows = await this.prisma.$queryRaw<{ result: EraseCounts }[]>`SELECT erase_soldier(${id}) AS result`;
      removed = rows[0]?.result ?? { forms: 0, movements: 0, signatures: 0, stored: 0, qmForms: 0, qmMovements: 0 };
    } catch (e) {
      // Something was signed out between the check and the erase.
      if (e instanceof Error && /still holds/.test(e.message)) {
        throw new ConflictException(`${name} עדיין מחזיק ציוד. יש לזכות אותו קודם.`);
      }
      throw e;
    }
    await this.events.record(SecurityEventType.SOLDIER_ERASED, {
      actorUserId: actor.id,
      detail: JSON.stringify({ name, removed }),
    });
    return removed;
  }
}
