import { describe, expect, it } from 'vitest';
import type { Item } from '../../lib/types';
import { basketAfterAdd, basketAfterRemoveKit, kitPiecesInBasket, linesForKit, newLine } from './BasketStep';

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

describe('basketAfterAdd', () => {
  const drone = item('d', 'רחפן אווטה', true);
  const prop = item('p', 'פרופלור', false);
  const set: Item = { ...item('s', 'אווטה זוג', false), category: 'KIT' };
  const rifle = item('r', 'M-4', true);

  it('adds an ordinary item and then what its kit brings', () => {
    expect(basketAfterAdd([], rifle, 1, [{ item: prop, quantity: 5 }]).map((l) => l.item.id)).toEqual(['r', 'p']);
  });

  it('adds only the contents of a kit item, never the kit item itself', () => {
    const rows = basketAfterAdd([], set, 1, [{ item: drone, quantity: 2 }, { item: prop, quantity: 12 }]);
    expect(rows.map((l) => l.item.id)).toEqual(['d', 'd', 'p']);
  });
});

describe('removing a kit with its base item', () => {
  const rifle = item('r', 'M-4', true);
  const mag = item('m', 'מחסנית', false);
  const strap = item('s', 'רצועה', false);
  const kit = [{ item: mag, quantity: 5 }, { item: strap, quantity: 1 }];

  it('offers the pieces the basket still holds, sized by the kit and capped at what is there', () => {
    const lines = [newLine(rifle, 1, 'X1'), newLine(mag, 8), newLine(item('o', 'אחר', false), 1)];
    const pieces = kitPiecesInBasket(lines, lines[0]?.id ?? '', kit);
    expect(pieces).toEqual([{ itemId: 'm', name: 'מחסנית', quantity: 5 }]);
  });

  it('offers nothing when no piece is in the basket', () => {
    const lines = [newLine(rifle, 1, 'X1')];
    expect(kitPiecesInBasket(lines, lines[0]?.id ?? '', kit)).toEqual([]);
  });

  it('drops the base and only the kit share of a bigger line, keeping what the operator unticked', () => {
    const lines = [newLine(rifle, 1, 'X1'), newLine(mag, 8), newLine(strap, 1)];
    const id = lines[0]?.id ?? '';
    const next = basketAfterRemoveKit(lines, id, [{ itemId: 'm', name: 'מחסנית', quantity: 5 }]);
    expect(next.map((l) => [l.item.id, l.quantity])).toEqual([['m', 3], ['s', 1]]);
  });

  it('removes a whole line when the kit takes all of it', () => {
    const lines = [newLine(rifle, 1, 'X1'), newLine(strap, 1)];
    const next = basketAfterRemoveKit(lines, lines[0]?.id ?? '', [{ itemId: 's', name: 'רצועה', quantity: 1 }]);
    expect(next).toEqual([]);
  });
});
