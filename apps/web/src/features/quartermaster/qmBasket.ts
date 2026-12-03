import type { QmHolding, QmItem } from '../../lib/types';

/** One row of the list a soldier is about to sign for: the whole list, not a change on top of what he holds. */
export type QmBasketLine = { item: QmItem; quantity: number; lineNotes: string };

export type QmChange = { itemId: string; name: string; unit: string; before: number; after: number };

/** The list he signs for now is the list he holds now: start the editor from it. */
export function basketFrom(holdings: readonly QmHolding[], items: readonly QmItem[]): QmBasketLine[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return holdings.map((h) => ({
    // An item deactivated since it was issued is still on his form; it can be kept or handed back, not increased.
    item:
      byId.get(h.itemId) ??
      { id: h.itemId, name: h.itemName, unitOfMeasure: h.unitOfMeasure, showInGrid: true, stockQty: 0, isActive: false, heldQty: h.quantity, availableQty: 0 },
    quantity: h.quantity,
    lineNotes: h.lineNotes ?? '',
  }));
}

/** How many of a line can be signed for: what he holds already plus what is left on the shelf. */
export function maxQuantity(line: QmBasketLine, held: ReadonlyMap<string, number>): number {
  const before = held.get(line.item.id) ?? 0;
  return line.item.isActive ? before + Math.max(line.item.availableQty, 0) : before;
}

/** The most one line can be set to on screen: no cap from the books, only a sane number; an inactive item cannot grow. */
export const MAX_LINE_QUANTITY = 9999;
export function ceilingQuantity(line: QmBasketLine, held: ReadonlyMap<string, number>): number {
  return line.item.isActive ? MAX_LINE_QUANTITY : (held.get(line.item.id) ?? 0);
}

/**
 * How many of a line go past what the books cover. The books (מצבה) can be behind what is really out, so this is
 * allowed, not refused: the stock is raised by it when the form is signed, and the screen says so first.
 */
export function overBooks(line: QmBasketLine, held: ReadonlyMap<string, number>): number {
  return line.item.isActive ? Math.max(0, line.quantity - maxQuantity(line, held)) : 0;
}

/** Every item whose quantity differs between what he holds and what the list says, in the list's order, removals last. */
export function changesOf(holdings: readonly QmHolding[], lines: readonly QmBasketLine[]): QmChange[] {
  const before = new Map(holdings.map((h) => [h.itemId, h]));
  const out: QmChange[] = [];
  for (const l of lines) {
    const was = before.get(l.item.id)?.quantity ?? 0;
    if (was !== l.quantity) out.push({ itemId: l.item.id, name: l.item.name, unit: l.item.unitOfMeasure, before: was, after: l.quantity });
  }
  const kept = new Set(lines.map((l) => l.item.id));
  for (const h of holdings) {
    if (!kept.has(h.itemId)) out.push({ itemId: h.itemId, name: h.itemName, unit: h.unitOfMeasure, before: h.quantity, after: 0 });
  }
  return out;
}

/** A change to a line's own note counts too, since it is printed on the form. */
export function notesChanged(holdings: readonly QmHolding[], lines: readonly QmBasketLine[]): boolean {
  const before = new Map(holdings.map((h) => [h.itemId, (h.lineNotes ?? '').trim()]));
  return lines.some((l) => before.has(l.item.id) && before.get(l.item.id) !== l.lineNotes.trim());
}

/** What kind of form this would be: nothing held yet is an issue, an empty list a return, anything else an update. */
export function kindOf(holdings: readonly QmHolding[], lines: readonly QmBasketLine[]): 'ISSUE' | 'UPDATE' | 'RETURN' {
  if (lines.length === 0) return 'RETURN';
  return holdings.length === 0 ? 'ISSUE' : 'UPDATE';
}
