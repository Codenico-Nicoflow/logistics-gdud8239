import { describe, expect, it } from 'vitest';
import type { Item } from '../../lib/types';
import { linesForKit } from './BasketStep';

const item = (id: string, name: string, isSerialized: boolean): Item => ({
  id, name, aliases: [], category: 'DRONE', isSerialized, inSummary: true, ifsunAllowed: false, authorizedQty: 0, yamahQty: 0,
  repairQty: 0, repairSerials: [], defaultQty: 1, unitOfMeasure: "יח'", unitPrice: null, isActive: true,
});

describe('linesForKit', () => {
  const drone = item('d', 'רחפן אווטה', true);
  const prop = item('p', 'פרופלור', false);

  it('makes one row per unit of a numbered item and one row for a plain item', () => {
    const rows = linesForKit([{ item: drone, quantity: 2 }, { item: prop, quantity: 12 }], new Set());
    expect(rows.map((r) => [r.item.id, r.quantity])).toEqual([['d', 1], ['d', 1], ['p', 12]]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(3);
  });

  it('skips what is already in the basket', () => {
    expect(linesForKit([{ item: drone, quantity: 2 }, { item: prop, quantity: 1 }], new Set(['d'])).map((r) => r.item.id)).toEqual(['p']);
  });
});
