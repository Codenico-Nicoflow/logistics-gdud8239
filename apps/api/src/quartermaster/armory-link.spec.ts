import { describe, expect, it, vi } from 'vitest';
import { qmKindsHeld, wouldClearArmory } from './armory-link';

describe('wouldClearArmory', () => {
  it('holds back only the return that takes the last open signature', () => {
    expect(wouldClearArmory(0, false)).toBe(true);
    expect(wouldClearArmory(2, false)).toBe(false);
  });

  it('never holds back a partial return, which leaves the signature open', () => {
    expect(wouldClearArmory(0, true)).toBe(false);
  });
});

describe('qmKindsHeld', () => {
  const groupBy = vi.fn(async () => [{ soldierId: 's1', _count: { _all: 3 } }]);
  const prisma = { qmHolding: { groupBy } } as unknown as Parameters<typeof qmKindsHeld>[0];

  it('says nothing, and asks the database nothing, while אפסנאות is off', async () => {
    groupBy.mockClear();
    expect((await qmKindsHeld(prisma, { isOn: async () => false }, ['s1'])).size).toBe(0);
    expect(groupBy).not.toHaveBeenCalled();
  });

  it('counts the kinds each soldier holds while it is on', async () => {
    const held = await qmKindsHeld(prisma, { isOn: async () => true }, ['s1', 's2']);
    expect(held.get('s1')).toBe(3);
    expect(held.get('s2')).toBeUndefined();
  });

  it('asks nothing for nobody', async () => {
    groupBy.mockClear();
    expect((await qmKindsHeld(prisma, { isOn: async () => true }, [])).size).toBe(0);
    expect(groupBy).not.toHaveBeenCalled();
  });
});
