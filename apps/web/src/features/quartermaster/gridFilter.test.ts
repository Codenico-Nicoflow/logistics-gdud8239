import { describe, expect, it } from 'vitest';
import type { QmGridRow } from '../../lib/types';
import { filterGrid, holderCounts, isFiltered, NO_FILTER } from './gridFilter';

const row = (id: string, name: string, cells: Record<string, number>, over: Partial<QmGridRow> = {}): QmGridRow => ({
  id, firstName: name, lastName: 'כהן', personalNumber: null, phone: null, isActive: true, isRasap: false, cells, hiddenKinds: 0, ...over,
});
const ROWS = [
  row('a', 'דנה', { vest: 1, helmet: 2 }),
  row('b', 'רון', { vest: 3 }),
  row('c', 'גל', {}),
  row('d', 'עדי', {}, { hiddenKinds: 1, others: { table: 2 } }),
];
const ids = (rows: QmGridRow[]): string[] => rows.map((r) => r.id);

describe('filterGrid', () => {
  it('is everyone when nothing is chosen', () => {
    expect(ids(filterGrid(ROWS, NO_FILTER))).toEqual(['a', 'b', 'c', 'd']);
    expect(isFiltered(NO_FILTER)).toBe(false);
  });

  it('keeps who holds any of the chosen items, or only who holds all of them', () => {
    expect(ids(filterGrid(ROWS, { ...NO_FILTER, itemIds: ['helmet', 'vest'], match: 'any' }))).toEqual(['a', 'b']);
    expect(ids(filterGrid(ROWS, { ...NO_FILTER, itemIds: ['helmet', 'vest'], match: 'all' }))).toEqual(['a']);
  });

  it('finds an item that has no column of its own', () => {
    expect(ids(filterGrid(ROWS, { ...NO_FILTER, itemIds: ['table'] }))).toEqual(['d']);
  });

  it('filters on holding anything or nothing, counting equipment with no column as holding', () => {
    expect(ids(filterGrid(ROWS, { ...NO_FILTER, status: 'holding' }))).toEqual(['a', 'b', 'd']);
    expect(ids(filterGrid(ROWS, { ...NO_FILTER, status: 'none' }))).toEqual(['c']);
  });

  it('combines with the name search, and counts holders per item', () => {
    expect(ids(filterGrid(ROWS, { ...NO_FILTER, query: 'דנה', itemIds: ['vest'] }))).toEqual(['a']);
    expect(holderCounts(ROWS, ['vest', 'helmet', 'table'])).toEqual(new Map([['vest', 2], ['helmet', 1], ['table', 1]]));
  });
});
