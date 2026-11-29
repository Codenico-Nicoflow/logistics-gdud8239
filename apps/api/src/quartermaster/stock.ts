import type { QmMovementKind } from '@prisma/client';

/** What each kind does to the stock. OPENING and INTAKE add, WRITE_OFF takes away. */
const SIGN: Record<QmMovementKind, 1 | -1> = { OPENING: 1, INTAKE: 1, WRITE_OFF: -1 };

/** מצבה from the history alone: the one place the number is computed, so it can never be typed. */
export function stockFrom(movements: readonly { kind: QmMovementKind; quantity: number }[]): number {
  return movements.reduce((sum, m) => sum + SIGN[m.kind] * m.quantity, 0);
}
