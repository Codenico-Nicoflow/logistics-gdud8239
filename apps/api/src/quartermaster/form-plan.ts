import type { QmFormKind } from '@prisma/client';

export type FormPlan = {
  kind: QmFormKind;
  /** Per item: how many more (positive) or fewer (negative) the soldier holds after this form. */
  changes: { itemId: string; delta: number }[];
};

/**
 * What signing `target` does to a soldier who holds `current`. Both are the soldier's WHOLE list, not a change on
 * top of it: a form always states everything he holds. Null when nothing differs, since there is nothing to sign.
 * A form with no lines is a return of everything; a first form for a soldier holding nothing is an issue.
 */
export function planForm(current: ReadonlyMap<string, number>, target: ReadonlyMap<string, number>): FormPlan | null {
  const changes: FormPlan['changes'] = [];
  for (const itemId of new Set([...current.keys(), ...target.keys()])) {
    const delta = (target.get(itemId) ?? 0) - (current.get(itemId) ?? 0);
    if (delta !== 0) changes.push({ itemId, delta });
  }
  if (changes.length === 0) return null;
  const kind: QmFormKind = target.size === 0 ? 'RETURN' : current.size === 0 ? 'ISSUE' : 'UPDATE';
  return { kind, changes };
}
