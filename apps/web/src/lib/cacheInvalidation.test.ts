// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '../app/store';
import { api } from './api';
import { calls, resetApi, respond } from '../test/mockApi';

/**
 * A screen that is open must reload when something elsewhere moves its numbers. Each case keeps a query
 * subscribed (as a mounted screen would), fires a mutation, and expects that query to be fetched again.
 */
const reads = (path: string): number => calls.filter((c) => c.method === 'GET' && c.path === path).length;

async function settle(): Promise<void> {
  await new Promise((r) => setTimeout(r, 30));
}

beforeEach(resetApi);
afterEach(() => vi.unstubAllGlobals());

const WATCHED: Record<string, () => { unsubscribe: () => void }> = {
  '/api/mesakem/sheet': () => store.dispatch(api.endpoints.mesakemSheet.initiate({ date: '2026-12-07' })),
  '/api/items': () => store.dispatch(api.endpoints.items.initiate()),
  '/api/reports/summary': () => store.dispatch(api.endpoints.summary.initiate()),
  '/api/attention': () => store.dispatch(api.endpoints.attention.initiate()),
  '/api/auth/me': () => store.dispatch(api.endpoints.me.initiate()),
};

describe('RTK cache invalidation', () => {
  it('an issue or a return refreshes מסכם, items, the summary and דרוש טיפול', async () => {
    respond({
      '/api/mesakem/sheet': { status: 200, body: { rows: [], signedCounts: [] } },
      '/api/items': { status: 200, body: [] },
      '/api/reports/summary': { status: 200, body: [] },
      '/api/attention': { status: 200, body: { items: [] } },
      'POST /api/signatures/return-everyone': { status: 200, body: { signatures: 0, soldiers: 0 } },
    });
    const subs = ['/api/mesakem/sheet', '/api/items', '/api/reports/summary', '/api/attention'].map((p) => WATCHED[p]?.());
    await settle();
    const before = ['/api/mesakem/sheet', '/api/items', '/api/reports/summary', '/api/attention'].map(reads);
    await store.dispatch(api.endpoints.returnEveryone.initiate({ confirm: 'x', reason: 'y' }));
    await settle();
    const after = ['/api/mesakem/sheet', '/api/items', '/api/reports/summary', '/api/attention'].map(reads);
    after.forEach((n, i) => expect(n).toBeGreaterThan(before[i] ?? 0));
    subs.forEach((s) => s?.unsubscribe());
  });

  it('editing a user refreshes who is signed in, so changed access shows without a reload', async () => {
    respond({
      '/api/auth/me': { status: 200, body: { user: { id: 'u' } } },
      'PATCH /api/users/u': { status: 200, body: { id: 'u' } },
    });
    const sub = WATCHED['/api/auth/me']?.();
    await settle();
    const before = reads('/api/auth/me');
    await store.dispatch(api.endpoints.updateUser.initiate({ id: 'u', displayName: 'x' }));
    await settle();
    expect(reads('/api/auth/me')).toBeGreaterThan(before);
    sub?.unsubscribe();
  });
});
