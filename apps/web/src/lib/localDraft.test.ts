// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { clearLocalDraft, readLocalDraft, scopeOf, writeLocalDraft } from './localDraft';

const schema = z.object({ text: z.string() });
const A = scopeOf({ id: 'u1', battalionId: 'b1' });
const B = scopeOf({ id: 'u2', battalionId: 'b1' });

beforeEach(() => localStorage.clear());

describe('local drafts', () => {
  it('gives back what was typed, to the same person only', () => {
    writeLocalDraft('x', A, { text: 'שלום' });
    expect(readLocalDraft('x', A, schema)).toEqual({ text: 'שלום' });
    expect(readLocalDraft('x', B, schema)).toBeNull();
  });

  it('forgets a draft older than a day', () => {
    writeLocalDraft('x', A, { text: 'old' }, 0);
    expect(readLocalDraft('x', A, schema, 24 * 60 * 60 * 1000)).toBeNull();
  });

  it('ignores a draft that no longer has the expected shape', () => {
    writeLocalDraft('x', A, { other: 1 });
    expect(readLocalDraft('x', A, schema)).toBeNull();
  });

  it('keeps nothing while nobody is signed in, and clears on request', () => {
    writeLocalDraft('x', null, { text: 'a' });
    expect(localStorage.length).toBe(0);
    writeLocalDraft('x', A, { text: 'a' });
    clearLocalDraft('x', A);
    expect(readLocalDraft('x', A, schema)).toBeNull();
  });
});
