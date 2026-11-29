import type { QmMovementKind } from '@prisma/client';

/**
 * What each kind does to מצבה. OPENING and INTAKE add, WRITE_OFF takes away. ISSUE and RETURN only move equipment
 * between the unit and a soldier: the unit still owns it, so they leave מצבה alone.
 */
const SIGN: Record<QmMovementKind, 1 | 0 | -1> = { OPENING: 1, INTAKE: 1, WRITE_OFF: -1, ISSUE: 0, RETURN: 0 };

/** מצבה from the history alone: the one place the number is computed, so it can never be typed. */
export function stockFrom(movements: readonly { kind: QmMovementKind; quantity: number }[]): number {
  return movements.reduce((sum, m) => sum + SIGN[m.kind] * m.quantity, 0);
}
