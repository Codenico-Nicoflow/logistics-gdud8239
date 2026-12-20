import { describe, expect, it } from 'vitest';
import type { OpenHoldingSoldier } from '../../lib/types';
import { filterSoldiers } from './openHoldingsFilter';

const line = (itemId: string, item: string, serial: string | null, outstanding: number, stored = 0) => ({ itemId, item, serial, outstanding, stored });
const dana: OpenHoldingSoldier = {
  id: 's1', name: 'דנה כהן', personalNumber: '1234567', company: 'A', isActive: true, outstanding: 3, stored: 0,
  lines: [line('rifle', 'M-16', 'ABC-1', 1), line('strap', 'רצועה', null, 2)],
};
const ron: OpenHoldingSoldier = {
  id: 's2', name: 'רון לוי', personalNumber: null, company: 'B', isActive: false, outstanding: 0, stored: 1,
  lines: [line('rifle', 'M-16', 'XYZ-9', 0, 1)],
};

describe('filterSoldiers', () => {
  it('keeps everyone when nothing is asked', () => {
    expect(filterSoldiers([dana, ron], '', null)).toHaveLength(2);
  });

  it('with an item picked, keeps only the soldiers who hold it and only that item’s lines', () => {
    const out = filterSoldiers([dana, ron], '', 'strap');
    expect(out.map((s) => s.name)).toEqual(['דנה כהן']);
    expect(out[0]?.lines.map((l) => l.item)).toEqual(['רצועה']);
    expect(out[0]?.outstanding).toBe(2);
  });

  it('a name or personal number match shows everything he holds', () => {
    expect(filterSoldiers([dana, ron], 'דנה', null)[0]?.lines).toHaveLength(2);
    expect(filterSoldiers([dana, ron], '1234', null)[0]?.lines).toHaveLength(2);
  });

  it('a מסד match finds its holder and shows just that line', () => {
    const out = filterSoldiers([dana, ron], 'xyz', null);
    expect(out.map((s) => s.name)).toEqual(['רון לוי']);
  });

  it('an item-name match narrows the lines', () => {
    const out = filterSoldiers([dana, ron], 'רצועה', null);
    expect(out.map((s) => s.name)).toEqual(['דנה כהן']);
    expect(out[0]?.lines).toHaveLength(1);
  });
});
