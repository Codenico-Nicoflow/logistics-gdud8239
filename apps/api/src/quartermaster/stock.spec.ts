import { describe, expect, it } from 'vitest';
import { gapOf, stockFrom } from './stock';

describe('stockFrom', () => {
  it('is zero for no history', () => {
    expect(stockFrom([])).toBe(0);
  });

  it('adds the opening stock and intakes and subtracts write-offs', () => {
    expect(
      stockFrom([
        { kind: 'OPENING', quantity: 100 },
        { kind: 'INTAKE', quantity: 20 },
        { kind: 'WRITE_OFF', quantity: 15 },
      ]),
    ).toBe(105);
  });

  it('does not count equipment handed to or back from a soldier: the unit still owns it', () => {
    expect(
      stockFrom([
        { kind: 'OPENING', quantity: 10 },
        { kind: 'ISSUE', quantity: 4 },
        { kind: 'RETURN', quantity: 1 },
      ]),
    ).toBe(10);
  });
});

describe('gapOf', () => {
  it('is zero when the shelf holds exactly what is left after what soldiers hold', () => {
    expect(gapOf(7, 3, 10)).toBe(0);
  });

  it('is negative when something is missing and positive for a surplus', () => {
    expect(gapOf(5, 3, 10)).toBe(-2);
    expect(gapOf(9, 3, 10)).toBe(2);
  });

  it('with nothing held is just counted minus stock', () => {
    expect(gapOf(8, 0, 10)).toBe(-2);
  });
});
