// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { AuthUser, Item } from '../../lib/types';
import { resetApi, respond } from '../../test/mockApi';
import { DocumentsPage } from './DocumentsPage';
import { HolderItemFilter, type ItemMatch } from './HolderItemFilter';

const f = he.signatures.filter;
const item = (id: string, name: string): Item =>
  ({ id, name, aliases: [], category: 'WEAPON', isSerialized: true, inSummary: true, ifsunAllowed: true, authorizedQty: 1, yamahQty: 0, repairQty: 0, repairSerials: [], defaultQty: 1, unitOfMeasure: "יח'", unitPrice: null, sortOrder: 10, isActive: true }) as Item;
const ITEMS = [item('n', 'נגב'), item('m', 'מאג'), item('r', 'M-4')];

function Harness({ seen }: { seen: { ids: string[]; match: ItemMatch }[] }) {
  const [ids, setIds] = useState<string[]>([]);
  const [match, setMatch] = useState<ItemMatch>('any');
  seen.push({ ids, match });
  return <HolderItemFilter items={ITEMS} selected={ids} match={match} onChange={(i, m) => (setIds(i), setMatch(m))} />;
}

// The option's own button takes the click (the row around it is only the listbox item).
const choose = (name: string): void => {
  fireEvent.click(within(screen.getByRole('option', { name })).getByRole('button'));
};

beforeEach(resetApi);
afterEach(cleanup);

describe('HolderItemFilter', () => {
  it('picks several item types from a searchable list, and offers any/all only with two or more', () => {
    const seen: { ids: string[]; match: ItemMatch }[] = [];
    render(<Harness seen={seen} />);
    const box = screen.getByRole('combobox', { name: f.itemLabel });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: 'נג' } });
    expect(screen.queryByRole('option', { name: 'מאג' })).toBeNull();
    choose('נגב');
    expect(screen.queryByRole('radiogroup', { name: f.matchLabel })).toBeNull();

    fireEvent.focus(box);
    choose('מאג');
    expect(seen.at(-1)).toEqual({ ids: ['n', 'm'], match: 'any' });
    fireEvent.click(screen.getByRole('radio', { name: f.matchAll }));
    expect(seen.at(-1)?.match).toBe('all');
  });

  it('removes one type, or clears them all', () => {
    const seen: { ids: string[]; match: ItemMatch }[] = [];
    render(<Harness seen={seen} />);
    const box = screen.getByRole('combobox', { name: f.itemLabel });
    for (const name of ['נגב', 'מאג']) {
      fireEvent.focus(box);
      choose(name);
    }
    fireEvent.click(screen.getByRole('button', { name: f.remove('נגב') }));
    expect(seen.at(-1)?.ids).toEqual(['m']);
    fireEvent.click(screen.getByRole('button', { name: f.clear }));
    expect(seen.at(-1)).toEqual({ ids: [], match: 'any' });
  });
});

describe('DocumentsPage with the item filter', () => {
  it('asks the server for the chosen items and says which of them each soldier holds', async () => {
    const admin: AuthUser = { id: 'u', username: 'x', displayName: 'x', role: 'admin', companyScope: null, battalionId: 'b1', homeBattalionId: 'b1', actorId: null, isPlatformAdmin: false, armoryAccess: true, quartermasterAccess: false };
    const queries: URLSearchParams[] = [];
    const holder = {
      id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1', phone: null, company: 'A', itemCount: 2, qmKinds: 0, forms: [],
      signatures: [
        { id: 'g1', itemId: 'n', quantity: 1, signedAt: '2026-11-01T09:00:00.000Z', needsAttention: false, itemInstance: null, ifsunRecords: [], item: { id: 'n', name: 'נגב', category: 'WEAPON', ifsunAllowed: false } },
        { id: 'g2', itemId: 'r', quantity: 1, signedAt: '2026-11-01T09:00:00.000Z', needsAttention: false, itemInstance: null, ifsunRecords: [], item: { id: 'r', name: 'M-4', category: 'WEAPON', ifsunAllowed: false } },
      ],
    };
    respond({
      '/api/signatures/holders': ({ search }) => {
        queries.push(search);
        return { status: 200, body: { rows: [holder], total: 1 } };
      },
      '/api/items': { status: 200, body: ITEMS },
      '/api/companies': { status: 200, body: [] },
    });
    render(
      <Provider store={store}>
        <ToastProvider>
          <MemoryRouter>
            <DocumentsPage user={admin} />
          </MemoryRouter>
        </ToastProvider>
      </Provider>,
    );
    await screen.findByText('דנה כהן');
    const box = screen.getByRole('combobox', { name: f.itemLabel });
    fireEvent.focus(box);
    choose('נגב');
    fireEvent.focus(box);
    choose('מאג');
    fireEvent.click(screen.getByRole('radio', { name: f.matchAll }));
    await waitFor(() => expect(queries.at(-1)?.get('itemIds')).toBe('n,m'));
    expect(queries.at(-1)?.get('match')).toBe('all');
    // He holds נגב (filtered) and M-4 (not): the row names only what matched.
    expect(await screen.findByText(f.holds('נגב'))).toBeTruthy();
  });
});
