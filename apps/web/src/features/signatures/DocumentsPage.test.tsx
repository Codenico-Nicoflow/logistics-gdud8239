// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { AuthUser } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { DocumentsPage } from './DocumentsPage';

const admin: AuthUser = { id: 'u', username: 'x', displayName: 'x', role: 'admin', companyScope: null, battalionId: 'b1', homeBattalionId: 'b1', actorId: null, isPlatformAdmin: false, armoryAccess: true, quartermasterAccess: false };
const HOLDER = {
  id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1234567', phone: null, receiptNo: '42', company: 'A', itemCount: 1, qmKinds: 0,
  signatures: [], forms: [],
};
const logistics: AuthUser = { ...admin, role: 'logistics' };
const SIGNATURE = {
  id: 'sig1', quantity: 1, signedAt: '2026-11-01T09:00:00.000Z', needsAttention: false, itemInstance: null, ifsunRecords: [],
  item: { id: 'i1', name: 'רצועה', category: 'ACCESSORY', ifsunAllowed: false },
};

function show(entry: string | { pathname: string; state: unknown }, holder: object = HOLDER, user: AuthUser = admin, extra: Parameters<typeof respond>[0] = {}): void {
  respond({
    '/api/signatures/holders': { status: 200, body: { rows: [holder], total: 1 } },
    ...extra,
    '/api/items': { status: 200, body: [] },
    '/api/issue-forms': { status: 200, body: { rows: [], total: 0 } },
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <DocumentsPage user={user} />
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

describe('DocumentsPage', () => {
  it('opens on the list with nobody selected', async () => {
    show('/documents');
    expect(await screen.findByText(he.documents.pickSoldier)).toBeTruthy();
  });

  it('shows the receipt number on the list row', async () => {
    show('/documents');
    expect(await screen.findByTitle(he.receiptNo.badgeTitle)).toBeTruthy();
  });

  it('opens the soldier ניפוק sent us, and searches for him by name', async () => {
    show({ pathname: '/documents', state: { soldierId: 's1', q: 'דנה כהן' } });
    expect(await screen.findByRole('button', { name: he.documents.tabItems })).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('דנה כהן');
    await waitFor(() => expect(calls.some((c) => c.path === '/api/signatures/holders')).toBe(true));
    expect(screen.queryByText(he.documents.pickSoldier)).toBeNull();
  });

  it('ignores router state that is not what ניפוק sends', async () => {
    show({ pathname: '/documents', state: { soldierId: 5 } });
    expect(await screen.findByText(he.documents.pickSoldier)).toBeTruthy();
  });
});

describe('a soldier who still holds אפסנאות equipment', () => {
  const holder = { ...HOLDER, qmKinds: 2, signatures: [SIGNATURE] };
  const open = async (user: AuthUser, extra: Parameters<typeof respond>[0] = {}): Promise<void> => {
    show({ pathname: '/documents', state: { soldierId: 's1', q: 'דנה כהן' } }, holder, user, extra);
    await screen.findByRole('button', { name: he.documents.tabItems });
  };

  it('is warned about the whole time, saying how many kinds and never what', async () => {
    await open(admin);
    expect(screen.getByText(he.documents.qmOpen(2))).toBeTruthy();
  });

  it('shows no warning for a soldier who holds nothing there', async () => {
    show({ pathname: '/documents', state: { soldierId: 's1', q: 'דנה כהן' } }, { ...HOLDER, signatures: [SIGNATURE] });
    await screen.findByRole('button', { name: he.documents.tabItems });
    expect(screen.queryByText(he.documents.qmOpen(0))).toBeNull();
    expect(screen.queryByText(/אפסנאות פתוח/)).toBeNull();
  });

  it('will not let a logistics user return everything, and says why before starting', async () => {
    await open(logistics);
    fireEvent.click(screen.getByRole('button', { name: he.documents.returnAllAction }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(he.documents.qmBlockedNonAdmin)).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: he.documents.returnAllAction }) as HTMLButtonElement).disabled).toBe(true);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('lets an admin do it only with a reason, which goes with every return', async () => {
    await open(admin, { 'POST /api/signatures/soldier/s1/return-all': { status: 201, body: {} } });
    fireEvent.click(screen.getByRole('button', { name: he.documents.returnAllAction }));
    const dialog = await screen.findByRole('dialog');
    const go = within(dialog).getByRole('button', { name: he.documents.qmOverrideAction }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(new RegExp(he.documents.qmOverrideReason)), { target: { value: 'שוחרר מהשירות' } });
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ qmOverrideReason: 'שוחרר מהשירות' });
  });

  it('is not asked for a reason by a soldier who holds nothing there', async () => {
    show({ pathname: '/documents', state: { soldierId: 's1', q: 'דנה כהן' } }, { ...HOLDER, signatures: [SIGNATURE] }, admin, { 'POST /api/signatures/soldier/s1/return-all': { status: 201, body: {} } });
    await screen.findByRole('button', { name: he.documents.tabItems });
    fireEvent.click(screen.getByRole('button', { name: he.documents.returnAllAction }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(new RegExp(he.documents.qmOverrideReason))).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: he.documents.returnAllAction }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({});
  });

  it('names the items in אפסון and asks to confirm, then credits them with the rest in one call', async () => {
    const stored = { ...SIGNATURE, ifsunRecords: [{ id: 'r1', quantity: 1, storedAt: '2026-11-02T09:00:00.000Z' }] };
    show({ pathname: '/documents', state: { soldierId: 's1', q: 'דנה כהן' } }, { ...HOLDER, signatures: [stored] }, admin, { 'POST /api/signatures/soldier/s1/return-all': { status: 201, body: { returned: 1 } } });
    await screen.findByRole('button', { name: he.documents.tabItems });
    fireEvent.click(screen.getByRole('button', { name: he.documents.returnAllAction }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(he.documents.returnAllStored('רצועה'))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: he.documents.returnAllStoredAction }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ includeStored: true });
  });
});

describe('crediting one item', () => {
  const OTHER = { ...SIGNATURE, id: 'sig2', item: { ...SIGNATURE.item, id: 'i2', name: 'קסדה' }, quantity: 3 };
  const open = async (extra: Parameters<typeof respond>[0] = {}): Promise<void> => {
    show({ pathname: '/documents', state: { soldierId: 's1', q: 'דנה כהן' } }, { ...HOLDER, signatures: [SIGNATURE, OTHER] }, admin, extra);
    await screen.findByRole('button', { name: he.documents.tabItems });
  };

  it('credits only that line, with no new signature', async () => {
    await open({ 'POST /api/signatures/sig1/return': { status: 201, body: {} } });
    fireEvent.click(screen.getAllByRole('button', { name: he.returnItem.action }).at(0) as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: he.returnItem.confirm }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const post = calls.filter((c) => c.method === 'POST');
    expect(post).toHaveLength(1);
    expect(post.at(0)?.path).toBe('/api/signatures/sig1/return');
    expect(post.at(0)?.body).toEqual({});
  });

  it('lets a bulk line come back partly', async () => {
    await open({ 'POST /api/signatures/sig2/return': { status: 201, body: {} } });
    fireEvent.click(screen.getAllByRole('button', { name: he.returnItem.action }).at(1) as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(new RegExp(he.returnItem.quantityLabel)), { target: { value: '2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: he.returnItem.confirm }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ quantity: 2 });
  });

  it('credits the kit pieces he holds together with the item, one call', async () => {
    const rifle = { ...SIGNATURE, id: 'sigR', item: { ...SIGNATURE.item, id: 'iR', name: 'M-4' } };
    const mags = { ...SIGNATURE, id: 'sigM', quantity: 8, item: { ...SIGNATURE.item, id: 'iM', name: 'מחסנית' } };
    show(
      { pathname: '/documents', state: { soldierId: 's1', q: 'דנה כהן' } },
      { ...HOLDER, signatures: [rifle, mags, SIGNATURE] },
      admin,
      {
        '/api/issue-bundle': { status: 200, body: [{ item: { id: 'iM', name: 'מחסנית' }, quantity: 5 }] },
        'POST /api/signatures/return-many': { status: 201, body: { returned: 2 } },
      },
    );
    await screen.findByRole('button', { name: he.documents.tabItems });
    fireEvent.click(screen.getAllByRole('button', { name: he.returnItem.action }).at(0) as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('מחסנית ×5')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: he.documents.returnAndKit(2) }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ lines: [{ id: 'sigR' }, { id: 'sigM', quantity: 5 }] });
  });
});
