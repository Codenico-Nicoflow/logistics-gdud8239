import { describe, expect, it } from 'vitest';
import type { QmHolding, QmItem } from '../../lib/types';
import { basketFrom, changesOf, kindOf, maxQuantity, type QmBasketLine } from './qmBasket';

const item = (id: string, over: Partial<QmItem> = {}): QmItem => ({
  id, name: id, unitOfMeasure: "יח'", showInGrid: true, stockQty: 10, isActive: true, heldQty: 0, availableQty: 10, ...over,
});
const held = (itemId: string, quantity: number): QmHolding => ({ itemId, itemName: itemId, unitOfMeasure: "יח'", quantity, lineNotes: null });
const line = (i: QmItem, quantity: number, lineNotes = ''): QmBasketLine => ({ item: i, quantity, lineNotes });

describe('basketFrom', () => {
  it('starts from what he holds, using the catalog item when it still exists', () => {
    const vest = item('vest');
    expect(basketFrom([held('vest', 2)], [vest])).toEqual([{ item: vest, quantity: 2, lineNotes: '' }]);
  });

  it('keeps an item that is no longer in the catalog, as inactive, so it can be handed back but not increased', () => {
    const [l] = basketFrom([held('old', 3)], []);
    expect(l?.item).toMatchObject({ id: 'old', isActive: false });
    expect(maxQuantity(l as QmBasketLine, new Map([['old', 3]]))).toBe(3);
  });
});

describe('maxQuantity', () => {
  it('is what he holds plus what is left on the shelf', () => {
    expect(maxQuantity(line(item('vest', { availableQty: 4 }), 2), new Map([['vest', 2]]))).toBe(6);
  });

  it('is only what is left for an item he does not hold, and never negative', () => {
    expect(maxQuantity(line(item('vest', { availableQty: 4 }), 1), new Map())).toBe(4);
    expect(maxQuantity(line(item('vest', { availableQty: -2 }), 1), new Map())).toBe(0);
  });

  it('cannot grow an inactive item', () => {
    expect(maxQuantity(line(item('vest', { isActive: false, availableQty: 9 }), 2), new Map([['vest', 2]]))).toBe(2);
  });
});

describe('changesOf', () => {
  it('lists additions, differences and removals, and nothing for an unchanged line', () => {
    const vest = item('vest');
    const helmet = item('helmet');
    const boots = item('boots');
    const changes = changesOf([held('vest', 1), held('helmet', 2), held('gone', 1)], [line(vest, 1), line(helmet, 1), line(boots, 3)]);
    expect(changes.map((c) => [c.itemId, c.before, c.after])).toEqual([
      ['helmet', 2, 1],
      ['boots', 0, 3],
      ['gone', 1, 0],
    ]);
  });

  it('is empty when the list equals what he holds', () => {
    expect(changesOf([held('vest', 2)], [line(item('vest'), 2)])).toEqual([]);
  });
});

describe('kindOf', () => {
  it('is an issue for a soldier holding nothing, a return for an empty list, otherwise an update', () => {
    expect(kindOf([], [line(item('vest'), 1)])).toBe('ISSUE');
    expect(kindOf([held('vest', 1)], [])).toBe('RETURN');
    expect(kindOf([held('vest', 1)], [line(item('vest'), 2)])).toBe('UPDATE');
  });
});
