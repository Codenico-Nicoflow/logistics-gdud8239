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

const withRasap: QmRasapCompany = {
  company: 'A', companyName: 'פלוגה א',
  rasap: { id: 's1', firstName: 'אלון', lastName: 'חגי', personalNumber: '1111' },
  holdings: [
    { itemId: 'table', itemName: 'שולחן', unitOfMeasure: "יח'", quantity: 3, lineNotes: 'נלקח על ידי הסמל' },
    { itemId: 'kettle', itemName: 'מייחם', unitOfMeasure: "יח'", quantity: 2, lineNotes: null },
  ],
  totalUnits: 5,
};
const without: QmRasapCompany = { company: 'B', companyName: 'פלוגה ב', rasap: null, holdings: [], totalUnits: 0 };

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
    expect(screen.getByText(t.units(5))).toBeTruthy();
  });

  it('says so when a company has no רס"פ, and offers to set one', async () => {
    show();
    expect(await screen.findByText(t.noRasap)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.set })).toBeTruthy();
  });

  it('says so when the רס"פ holds nothing yet', async () => {
    show([{ ...withRasap, holdings: [], totalUnits: 0 }]);
    expect(await screen.findByText(t.holdsNothing)).toBeTruthy();
  });

  it('links to the issue screen for his equipment', async () => {
    show();
    const link = (await screen.findByRole('link', { name: t.update })) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/quartermaster');
  });

  it('sets a רס"פ from the soldiers of that company only', async () => {
    show([without], {
      '/api/soldiers': ({ search }) => ({
        status: 200,
        body: { rows: [{ id: 's9', firstName: 'יונתן', lastName: 'דדוש', personalNumber: '9999', phone: null, receiptNo: null, company: search.get('company'), isActive: true, isAttached: false, openSignatureCount: 0, isEnlisted: true }], total: 1 },
      }),
      'PUT /api/quartermaster/rasaps/B': { status: 200, body: { company: 'B', soldierId: 's9' } },
    });
    fireEvent.click(await screen.findByRole('button', { name: t.set }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByPlaceholderText(he.issue.searchSoldier), { target: { value: 'יונתן' } });
    fireEvent.click(await within(dialog).findByRole('button', { name: /יונתן דדוש/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ soldierId: 's9' });
    expect(calls.find((c) => c.path === '/api/soldiers')).toBeTruthy();
  });

  it('removes a רס"פ without touching his equipment', async () => {
    show([withRasap], { 'PUT /api/quartermaster/rasaps/A': { status: 200, body: { company: 'A', soldierId: null } } });
    fireEvent.click(await screen.findByRole('button', { name: t.clear }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ soldierId: null });
  });
});
