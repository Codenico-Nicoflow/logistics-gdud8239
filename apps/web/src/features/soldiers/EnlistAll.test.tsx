// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { AuthUser, Role, SoldierSummary } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { SoldiersPage } from './SoldiersPage';

const t = he.soldiers.enlistAll;
const soldier = (over: Partial<SoldierSummary> = {}): SoldierSummary => ({
  id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1234567', phone: '0501234567', receiptNo: null, company: 'A',
  isActive: true, isAttached: false, openSignatureCount: 0, isEnlisted: false, ...over,
});
const user = (role: Role, over: Partial<AuthUser> = {}): AuthUser => ({
  id: 'u', username: 'x', displayName: 'x', role, companyScope: null, battalionId: 'b1', homeBattalionId: 'b1', actorId: null,
  isPlatformAdmin: false, armoryAccess: true, quartermasterAccess: false, ...over,
});
function show(u: AuthUser, preview: object = { period: 'תעסוקה 7', toEnlist: 3, alreadyEnlisted: 1 }): void {
  respond({
    '/api/soldiers': { status: 200, body: { rows: [soldier()], total: 1 } },
    '/api/soldiers/enlist-all/preview': { status: 200, body: preview },
    'POST /api/soldiers/enlist-all': { status: 201, body: { enlisted: 3 } },
    'PATCH /api/soldiers/s1/enlistment': { status: 200, body: { isEnlisted: true } },
  });
  render(<Provider store={store}><ToastProvider><MemoryRouter><SoldiersPage user={u} /></MemoryRouter></ToastProvider></Provider>);
}

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('חייל את כולם', () => {
  it('shows the size of it and enlists everyone with one confirmation', async () => {
    show(user('admin'));
    fireEvent.click(await screen.findByRole('button', { name: t.action }));
    expect(await screen.findByText(t.stats(3, 1))).toBeTruthy();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: t.confirm }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/soldiers/enlist-all')).toBe(true));
  });

  it('cannot be confirmed when everyone is already enlisted or no period is active', async () => {
    show(user('admin'), { period: 'תעסוקה 7', toEnlist: 0, alreadyEnlisted: 4 });
    fireEvent.click(await screen.findByRole('button', { name: t.action }));
    expect(await screen.findByText(t.nothing)).toBeTruthy();
    expect((within(screen.getByRole('alertdialog')).getByRole('button', { name: t.confirm }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    resetApi();
    show(user('admin'), { period: null, toEnlist: 0, alreadyEnlisted: 0 });
    fireEvent.click(await screen.findByRole('button', { name: t.action }));
    expect(await screen.findByText(t.noPeriod)).toBeTruthy();
  });

  it('is for admin alone, but logistics can enlist one soldier', async () => {
    show(user('logistics'));
    await screen.findAllByText(/דנה כהן/);
    expect(screen.queryByRole('button', { name: t.action })).toBeNull();
    fireEvent.click(screen.getAllByRole('switch')[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: he.soldiers.confirmEnlistAction }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/api/soldiers/s1/enlistment')).toBe(true));
  });

  it('is not offered to a user outside the armory', async () => {
    show(user('logistics', { armoryAccess: false, quartermasterAccess: true }));
    await screen.findAllByText(/דנה כהן/);
    expect(screen.queryByRole('button', { name: t.action })).toBeNull();
  });
});
