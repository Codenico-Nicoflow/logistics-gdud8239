import { describe, expect, it } from 'vitest';
import type { HolderSignature } from '../../lib/types';
import { storedAtRisk } from './storedAtRisk';

const sig = (id: string, name: string, stored: number, serial: string | null = null): HolderSignature =>
  ({
    id, quantity: 3, item: { id, name }, itemInstance: serial ? { id: `${id}-i`, serial } : null,
    ifsunRecords: stored ? [{ id: 'r', quantity: stored, storedAt: '' }] : [],
  }) as unknown as HolderSignature;
const line = (id: string, quantity: number, serial = '') => ({ item: { id }, serial, quantity });

describe('storedAtRisk', () => {
  it('is empty when nothing is stored or every stored item is kept in full', () => {
    expect(storedAtRisk([sig('a', 'מקלע', 0)], [])).toEqual([]);
    expect(storedAtRisk([sig('a', 'מקלע', 2)], [line('a', 3)])).toEqual([]);
  });

  it('names a stored item that is dropped or cut below what is stored', () => {
    expect(storedAtRisk([sig('a', 'מקלע', 2)], [])).toEqual(['מקלע']);
    expect(storedAtRisk([sig('a', 'מקלע', 2)], [line('a', 1)])).toEqual(['מקלע']);
  });

  it('matches a serialized item by its מסד', () => {
    expect(storedAtRisk([sig('a', 'נשק', 1, 'X1')], [line('a', 1, 'X2')])).toEqual(['נשק']);
    expect(storedAtRisk([sig('a', 'נשק', 1, 'X1')], [line('a', 1, 'X1')])).toEqual([]);
  });

  it('lets the last row of a repeated item decide, like the server', () => {
    expect(storedAtRisk([sig('a', 'מקלע', 2)], [line('a', 3), line('a', 1)])).toEqual(['מקלע']);
    expect(storedAtRisk([sig('a', 'מקלע', 2)], [line('a', 1), line('a', 3)])).toEqual([]);
  });
});
