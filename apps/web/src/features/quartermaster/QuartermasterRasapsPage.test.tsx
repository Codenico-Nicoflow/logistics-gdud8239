// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { QmRasapCompany } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { QuartermasterRasapsPage } from './QuartermasterRasapsPage';

const t = he.quartermaster.rasaps;

const alon = {
  soldier: { id: 's1', firstName: 'אלון', lastName: 'חגי', personalNumber: '1111' },
  receiptNo: '4421',
  latestForm: { id: 'f12', formNo: 12, kind: 'UPDATE' as const, signedAt: '2026-11-20T09:00:00.000Z' },
  holdings: [
    { itemId: 'table', itemName: 'שולחן', unitOfMeasure: "יח'", quantity: 3, lineNotes: 'נלקח על ידי הסמל' },
    { itemId: 'kettle', itemName: 'מייחם', unitOfMeasure: "יח'", quantity: 2, lineNotes: null },
  ],
  totalUnits: 5,
};
const yossi = { soldier: { id: 's2', firstName: 'יוסי', lastName: 'לוי', personalNumber: '2222' }, receiptNo: null, latestForm: null, holdings: [], totalUnits: 0 };
const withRasap: QmRasapCompany = { company: 'A', companyName: 'פלוגה א', rasaps: [alon], totalUnits: 5 };
const several: QmRasapCompany = { company: 'HQ', companyName: 'מפקדה', rasaps: [alon, yossi], totalUnits: 5 };
const without: QmRasapCompany = { company: 'B', companyName: 'פלוגה ב', rasaps: [], totalUnits: 0 };

function show(data: QmRasapCompany[] = [withRasap, without], extra: Parameters<typeof respond>[0] = {}): void {
  respond({
    '/api/quartermaster/rasaps': { status: 200, body: data },
    '/api/companies': { status: 200, body: [] },
    ...extra,
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter>
          <QuartermasterRasapsPage />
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

describe('the רס"פים', () => {
  it('shows each company with its רס"פ, what he holds with the notes, and the unit total', async () => {
    show();
    expect(await screen.findByText('אלון חגי')).toBeTruthy();
    expect(screen.getByText('שולחן')).toBeTruthy();
    expect(screen.getByText('נלקח על ידי הסמל')).toBeTruthy();
    expect(screen.getAllByText(t.units(5)).length).toBeGreaterThan(0);
  });

  it('shows every רס"פ of a company that has several, each with his own equipment', async () => {
    show([several]);
    expect(await screen.findByText('אלון חגי')).toBeTruthy();
    expect(screen.getByText('יוסי לוי')).toBeTruthy();
    expect(screen.getByText('שולחן')).toBeTruthy();
    expect(screen.getByText(t.holdsNothing)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: t.update })).toHaveLength(2);
  });

  it('puts his receipt number and latest form on the card, with a way to open the form', async () => {
    show([withRasap]);
    expect(await screen.findByText('4421')).toBeTruthy();
    expect(screen.getByText(t.lastForm(12, '20.11'))).toBeTruthy();
    const link = screen.getByRole('link', { name: t.openLastForm }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/api/quartermaster/forms/f12/print');
  });

  it('says so when a רס"פ has no receipt number or no form yet', async () => {
    show([{ ...several, rasaps: [yossi] }]);
    expect(await screen.findByText(t.noReceipt)).toBeTruthy();
    expect(screen.getByText(t.noForm)).toBeTruthy();
    expect(screen.queryByRole('link', { name: t.openLastForm })).toBeNull();
  });

  it('explains what the update button does, right under it', async () => {
    show([withRasap]);
    expect(await screen.findByText(t.updateHint)).toBeTruthy();
    expect(screen.getByRole('link', { name: t.update })).toBeTruthy();
  });

  it('says so when a company has no רס"פ, and offers to add one', async () => {
    show();
    expect(await screen.findByText(t.noRasap)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: t.add }).length).toBeGreaterThan(0);
  });

  it('offers to add another to a company that already has one', async () => {
    show([withRasap]);
    expect(await screen.findByRole('button', { name: t.add })).toBeTruthy();
  });

  it('links each to the issue screen for his equipment', async () => {
    show([withRasap]);
    const link = (await screen.findByRole('link', { name: t.update })) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/quartermaster');
  });

  it('adds a רס"פ from the soldiers of that company only', async () => {
    show([without], {
      '/api/soldiers': ({ search }) => ({
        status: 200,
        body: { rows: [{ id: 's9', firstName: 'יונתן', lastName: 'דדוש', personalNumber: '9999', phone: null, receiptNo: null, company: search.get('company'), isActive: true, isAttached: false, openSignatureCount: 0, isEnlisted: true }], total: 1 },
      }),
      'POST /api/quartermaster/rasaps/B': { status: 201, body: { company: 'B', soldierId: 's9' } },
    });
    fireEvent.click(await screen.findByRole('button', { name: t.add }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText(he.issue.searchSoldier), { target: { value: 'יונתן' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /יונתן דדוש/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ soldierId: 's9' });
    expect(calls.find((c) => c.path === '/api/soldiers')).toBeTruthy();
  });

  it('will not offer a soldier who already is one of the company’s רס"פים', async () => {
    show([withRasap], {
      '/api/soldiers': { status: 200, body: { rows: [{ id: 's1', firstName: 'אלון', lastName: 'חגי', personalNumber: '1111', phone: null, receiptNo: null, company: 'A', isActive: true, isAttached: false, openSignatureCount: 0, isEnlisted: true }], total: 1 } },
    });
    fireEvent.click(await screen.findByRole('button', { name: t.add }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText(he.issue.searchSoldier), { target: { value: 'אלון' } });
    const row = await within(dialog).findByRole('button', { name: /אלון חגי/ });
    expect((row as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).getByText(t.already)).toBeTruthy();
  });

  it('removes one of several without touching the others', async () => {
    show([several], { 'DELETE /api/quartermaster/rasaps/HQ/s2': { status: 200, body: { company: 'HQ', soldierId: 's2' } } });
    fireEvent.click(await screen.findByRole('button', { name: t.removeNamed('יוסי לוי') }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(calls.find((c) => c.method === 'DELETE')?.path).toBe('/api/quartermaster/rasaps/HQ/s2');
  });
});
