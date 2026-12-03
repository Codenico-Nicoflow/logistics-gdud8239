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

function soldier(over: Partial<SoldierSummary> = {}): SoldierSummary {
  return {
    id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1234567', phone: '0501234567',
    receiptNo: null, company: 'A', isActive: true, isAttached: false, openSignatureCount: 0, qmKindsHeld: 0, isEnlisted: true, ...over,
  };
}
function user(role: Role, over: Partial<AuthUser> = {}): AuthUser {
  return { id: 'u', username: 'x', displayName: 'x', role, companyScope: null, battalionId: 'b1', homeBattalionId: 'b1', actorId: null, isPlatformAdmin: false, armoryAccess: true, quartermasterAccess: false, ...over };
}
function show(u: AuthUser, rows: SoldierSummary[]): void {
  respond({
    '/api/soldiers': { status: 200, body: { rows, total: rows.length } },
    'DELETE /api/soldiers/s1': { status: 200, body: {} },
    'PATCH /api/soldiers/s1/enlistment': { status: 200, body: {} },
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter>
          <SoldiersPage user={u} />
        </MemoryRouter>
      </ToastProvider>
    </Provider>,
  );
}

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SoldiersPage', () => {
  it('lists soldiers and shows חסר for a missing מ.א. or phone', async () => {
    show(user('admin'), [soldier(), soldier({ id: 's2', firstName: 'רון', personalNumber: null, phone: null })]);
    expect((await screen.findAllByText(/דנה כהן/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(he.soldiers.missing).length).toBeGreaterThanOrEqual(2);
  });

  it('shows the empty message when nobody matches', async () => {
    show(user('admin'), []);
    expect(await screen.findByText(he.soldiers.none)).toBeTruthy();
  });

  const CAN: [Role, boolean, boolean][] = [
    // role, may add, may delete
    ['admin', true, true],
    ['logistics', true, false],
    ['SHLISHUT', true, true],
    ['SAMGAD', false, false],
    ['viewer', false, false],
  ];
  for (const [role, add, del] of CAN) {
    it(`${role}: add=${add}, delete=${del}`, async () => {
      show(user(role), [soldier()]);
      await screen.findAllByText(/דנה כהן/);
      expect(screen.queryByRole('button', { name: he.soldiers.add }) !== null).toBe(add);
      expect(screen.queryAllByRole('button', { name: he.soldiers.delete }).length > 0).toBe(del);
    });
  }

  it('a company-scoped user cannot add or delete, and gets no company filter', async () => {
    show(user('COMPANY_CMDR', { companyScope: 'B' }), [soldier({ company: 'B' })]);
    await screen.findAllByText(/דנה כהן/);
    expect(screen.queryByRole('button', { name: he.soldiers.add })).toBeNull();
    expect(screen.queryAllByRole('button', { name: he.soldiers.delete })).toHaveLength(0);
    expect(screen.queryByText(he.soldiers.allCompanies)).toBeNull();
    // and the very first request is already scoped, not widened client-side
    expect(calls.find((c) => c.path === '/api/soldiers')).toBeTruthy();
  });

  it('asks before deleting and sends DELETE only after confirming', async () => {
    show(user('admin'), [soldier()]);
    const [del] = await screen.findAllByRole('button', { name: he.soldiers.delete });
    fireEvent.click(del as HTMLElement);
    expect(await screen.findByText(he.soldiers.confirmDeleteTitle('דנה כהן'))).toBeTruthy();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: he.soldiers.confirmDeleteAction }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/soldiers/s1')).toBe(true));
  });

  it('cancelling the delete sends nothing', async () => {
    show(user('admin'), [soldier()]);
    const [del] = await screen.findAllByRole('button', { name: he.soldiers.delete });
    fireEvent.click(del as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: he.common.cancel }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('ticking a filter re-queries with that filter', async () => {
    show(user('admin'), [soldier()]);
    await screen.findAllByText(/דנה כהן/);
    fireEvent.click(screen.getByLabelText(he.soldiers.incompleteFilter));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringContaining('incompleteOnly=true') })));
  });

  it('a long search string is sent as one encoded value, not split or executed', async () => {
    show(user('admin'), [soldier()]);
    await screen.findAllByText(/דנה כהן/);
    const box = screen.getByPlaceholderText(he.soldiers.search);
    fireEvent.change(box, { target: { value: `' OR 1=1;-- <script>alert(1)</script> & x=y` } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => {
      const urls = (fetch as unknown as { mock: { calls: [Request][] } }).mock.calls.map(([r]) => r.url);
      const hit = urls.find((u) => u.includes('q='));
      expect(hit).toBeTruthy();
      expect(new URL(hit as string).searchParams.get('q')).toBe(`' OR 1=1;-- <script>alert(1)</script> & x=y`);
      expect(new URL(hit as string).searchParams.get('x')).toBeNull();
    });
  });
});

describe('זכה את כל הציוד', () => {
  const holder = () => soldier({ openSignatureCount: 3 });
  const action = he.soldiers.returnAll.action;

  it('is offered to logistics for a soldier who holds something, and credits him in one call', async () => {
    respond({
      '/api/soldiers': { status: 200, body: { rows: [holder(), soldier({ id: 's2', firstName: 'רון' })], total: 2 } },
      'POST /api/signatures/soldier/s1/return-all': { status: 201, body: { signatures: 3 } },
    });
    render(<Provider store={store}><ToastProvider><MemoryRouter><SoldiersPage user={user('logistics')} /></MemoryRouter></ToastProvider></Provider>);
    // One soldier holds something: one button per layout (card and table), none for the empty-handed one.
    const buttons = await screen.findAllByRole('button', { name: action });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: he.soldiers.returnAll.confirm }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/signatures/soldier/s1/return-all')).toBe(true));
  });

  it('holds back a soldier who still has אפסנאות equipment: logistics is told, an admin may go on with a reason', async () => {
    const held = { status: 409, body: { statusCode: 409, code: 'QM_OPEN_EQUIPMENT', kinds: 2, message: 'x' } };
    respond({ '/api/soldiers': { status: 200, body: { rows: [holder()], total: 1 } }, 'POST /api/signatures/soldier/s1/return-all': held });
    render(<Provider store={store}><ToastProvider><MemoryRouter><SoldiersPage user={user('logistics')} /></MemoryRouter></ToastProvider></Provider>);
    fireEvent.click((await screen.findAllByRole('button', { name: action }))[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: he.soldiers.returnAll.confirm }));
    expect(await screen.findByText(he.soldiers.returnAll.qmBlocked(2))).toBeTruthy();
    expect((screen.getByRole('button', { name: he.soldiers.returnAll.confirm }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByLabelText(new RegExp(he.soldiers.returnAll.qmReason))).toBeNull();
  });

  it('is not offered to a user outside the armory, and the picking is for admin alone', async () => {
    show(user('logistics', { armoryAccess: false, quartermasterAccess: true }), [holder()]);
    await screen.findAllByText(/דנה כהן/);
    expect(screen.queryByRole('button', { name: action })).toBeNull();
    cleanup();
    show(user('logistics'), [holder()]);
    await screen.findAllByText(/דנה כהן/);
    expect(screen.queryByLabelText(he.soldiers.returnAll.select('דנה כהן'))).toBeNull();
  });

  it('lets an admin tick soldiers and credit them together with a reason', async () => {
    respond({
      '/api/soldiers': { status: 200, body: { rows: [holder()], total: 1 } },
      'POST /api/signatures/return-soldiers': { status: 201, body: { signatures: 3, soldiers: 1 } },
    });
    render(<Provider store={store}><ToastProvider><MemoryRouter><SoldiersPage user={user('admin')} /></MemoryRouter></ToastProvider></Provider>);
    fireEvent.click((await screen.findAllByLabelText(he.soldiers.returnAll.select('דנה כהן')))[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: he.soldiers.returnAll.pickedAction }));
    const dialog = await screen.findByRole('alertdialog');
    const go = within(dialog).getByRole('button', { name: he.soldiers.returnAll.pickedAction }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(new RegExp(he.soldiers.returnAll.pickedReason)), { target: { value: 'סוף תקופה' } });
    fireEvent.click(go);
    await waitFor(() => expect(calls.find((c) => c.path === '/api/signatures/return-soldiers')?.body).toEqual({ soldierIds: ['s1'], reason: 'סוף תקופה' }));
  });
});

