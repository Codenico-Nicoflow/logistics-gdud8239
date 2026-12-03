import type { QmGridRow } from '../../lib/types';
import { normalizeSearch } from '../../lib/search';

export type HoldStatus = 'all' | 'holding' | 'none';
export type MatchMode = 'any' | 'all';
export type GridFilter = { query: string; itemIds: readonly string[]; match: MatchMode; status: HoldStatus };

export const NO_FILTER: GridFilter = { query: '', itemIds: [], match: 'any', status: 'all' };

const fullName = (s: Pick<QmGridRow, 'firstName' | 'lastName'>): string => `${s.firstName} ${s.lastName}`;

/** What he physically holds of one item: a column's quantity, else the one with no column, else nothing. */
export const heldQty = (s: QmGridRow, itemId: string): number => s.cells[itemId] ?? s.others?.[itemId] ?? 0;

export const holdsAnything = (s: QmGridRow): boolean => Object.keys(s.cells).length > 0 || s.hiddenKinds > 0;

export const isFiltered = (f: GridFilter): boolean => f.query.trim() !== '' || f.itemIds.length > 0 || f.status !== 'all';

/**
 * Soldiers who match every part of the filter. Items chosen means "holds it", so the holding status is moot then:
 * `any` keeps who holds at least one of them, `all` only who holds every one.
 */
export function filterGrid(rows: readonly QmGridRow[], f: GridFilter): QmGridRow[] {
  const q = normalizeSearch(f.query);
  return rows.filter((s) => {
    if (q && !normalizeSearch(`${fullName(s)} ${s.personalNumber ?? ''}`).includes(q)) return false;
    if (f.itemIds.length > 0) {
      const holds = (id: string): boolean => heldQty(s, id) > 0;
      return f.match === 'all' ? f.itemIds.every(holds) : f.itemIds.some(holds);
    }
    if (f.status === 'holding') return holdsAnything(s);
    if (f.status === 'none') return !holdsAnything(s);
    return true;
  });
}

/** How many soldiers hold each item, so the picker can say "12 מחזיקים" before anything is chosen. */
export function holderCounts(rows: readonly QmGridRow[], itemIds: readonly string[]): Map<string, number> {
  return new Map(itemIds.map((id) => [id, rows.filter((s) => heldQty(s, id) > 0).length]));
}
