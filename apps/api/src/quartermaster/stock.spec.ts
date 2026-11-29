import { describe, expect, it } from 'vitest';
import { stockFrom } from './stock';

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
