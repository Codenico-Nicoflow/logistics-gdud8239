// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import { calls, resetApi, respond } from '../../test/mockApi';
import { ItemOrderDialog, moved } from './ItemOrderDialog';

const t = he.catalog.order;
const item = (id: string, name: string, isActive = true) => ({ id, name, aliases: [], category: 'WEAPON', isSerialized: true, inSummary: true, ifsunAllowed: true, authorizedQty: 1, yamahQty: 0, repairQty: 0, repairSerials: [], defaultQty: 1, unitOfMeasure: "יח'", unitPrice: null, sortOrder: 10, isActive });

function show(): void {
  respond({
    '/api/items': { status: 200, body: [item('a', 'M-4'), item('b', 'נגב'), item('c', 'מאג', false)] },
    'PUT /api/items/order': { status: 200, body: { count: 3 } },
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <ItemOrderDialog onClose={() => undefined} />
      </ToastProvider>
    </Provider>,
  );
}
const names = (): string[] => screen.getAllByText(/^(M-4|נגב|מאג)$/).map((n) => n.textContent ?? '');

beforeEach(resetApi);
afterEach(cleanup);

describe('moved', () => {
  it('puts an id at an index of the list without it', () => {
    expect(moved(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(moved(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a']);
    expect(moved(['a', 'b', 'c'], 'b', 99)).toEqual(['a', 'c', 'b']);
  });
});

describe('item order dialog', () => {
  it('shows the server order, with nothing to save until something moves', async () => {
    show();
    await screen.findByText('M-4');
    expect(names()).toEqual(['M-4', 'נגב', 'מאג']);
    expect((screen.getByRole('button', { name: t.save }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('moves one step with the arrows and saves the whole list', async () => {
    show();
    await screen.findByText('M-4');
    fireEvent.click(screen.getByRole('button', { name: `${t.down}: M-4` }));
    expect(names()).toEqual(['נגב', 'M-4', 'מאג']);
    fireEvent.click(screen.getByRole('button', { name: t.save }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ ids: ['b', 'a', 'c'] }));
  });

  it('picks an item up and puts it down in a chosen place', async () => {
    show();
    await screen.findByText('M-4');
    fireEvent.click(screen.getAllByRole('button', { name: t.move })[2] as HTMLElement);
    fireEvent.click(screen.getAllByRole('button', { name: t.placeHere })[0] as HTMLElement);
    expect(names()).toEqual(['מאג', 'M-4', 'נגב']);
  });

  it('resets to category and name only after a confirmation', async () => {
    show();
    await screen.findByText('M-4');
    fireEvent.click(screen.getByRole('button', { name: t.reset }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: t.confirmReset }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ reset: true }));
  });
});
