import type { ModulesService } from '../modules/modules.service';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * How many kinds of אפסנאות equipment each of these soldiers holds, for the armory to see. Asked only while the
 * battalion has אפסנאות on: with it off nothing is held as far as the armory is concerned, so the armory behaves
 * exactly as it did before אפסנאות existed. Read-only, and it says how much, never what: the armory is told he is
 * not clear, not what is in the אפסנאות's books.
 */
export async function qmKindsHeld(
  prisma: Pick<PrismaService, 'qmHolding'>,
  modules: Pick<ModulesService, 'isOn'>,
  soldierIds: readonly string[],
): Promise<Map<string, number>> {
  if (soldierIds.length === 0 || !(await modules.isOn('quartermaster'))) return new Map();
  const rows = await prisma.qmHolding.groupBy({ by: ['soldierId'], where: { soldierId: { in: [...soldierIds] } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.soldierId, r._count._all]));
}

/**
 * Whether returning this signature would leave the soldier with nothing from the armory while he still holds אפסנאות
 * equipment. A partial return, or one that leaves another open signature, never does: only the last thing out is held back.
 */
export function wouldClearArmory(openOthers: number, isPartial: boolean): boolean {
  return !isPartial && openOthers === 0;
}
