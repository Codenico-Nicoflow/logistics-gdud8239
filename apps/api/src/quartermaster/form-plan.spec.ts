import { describe, expect, it } from 'vitest';
import { planForm } from './form-plan';

const m = (entries: [string, number][]) => new Map(entries);

describe('planForm', () => {
  it('is an issue when the soldier holds nothing yet', () => {
    expect(planForm(m([]), m([['vest', 1], ['helmet', 2]]))).toEqual({
      kind: 'ISSUE',
      changes: [
        { itemId: 'vest', delta: 1 },
        { itemId: 'helmet', delta: 2 },
      ],
    });
  });

  it('is an update when he already holds something and the list changes, and reports each difference', () => {
    expect(planForm(m([['vest', 1], ['helmet', 2]]), m([['vest', 1], ['helmet', 1], ['boots', 1]]))).toEqual({
      kind: 'UPDATE',
      changes: [
        { itemId: 'helmet', delta: -1 },
        { itemId: 'boots', delta: 1 },
      ],
    });
  });

  it('is a return when the new list is empty', () => {
    expect(planForm(m([['vest', 1], ['helmet', 2]]), m([]))).toEqual({
      kind: 'RETURN',
      changes: [
        { itemId: 'vest', delta: -1 },
        { itemId: 'helmet', delta: -2 },
      ],
    });
  });

  it('is nothing at all when the lists are the same, or both empty', () => {
    expect(planForm(m([['vest', 1]]), m([['vest', 1]]))).toBeNull();
    expect(planForm(m([]), m([]))).toBeNull();
  });

  it('counts an item taken away entirely as a decrease of all of it', () => {
    expect(planForm(m([['vest', 3], ['helmet', 1]]), m([['helmet', 1]]))?.changes).toEqual([{ itemId: 'vest', delta: -3 }]);
  });
});
