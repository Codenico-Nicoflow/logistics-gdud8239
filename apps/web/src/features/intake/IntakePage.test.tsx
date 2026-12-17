// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { Item } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { IntakePage } from './IntakePage';

const RIFLE: Item = {
  id: 'rifle', name: 'M-16', aliases: [], category: 'WEAPON', isSerialized: true, inSummary: true, ifsunAllowed: false, authorizedQty: 3,
  yamahQty: 0, repairQty: 0, repairSerials: [], defaultQty: 1, unitOfMeasure: "יח'", unitPrice: null, isActive: true,
};

beforeEach(() => {
  resetApi();
  localStorage.clear();
});
afterEach(cleanup);

describe('קליטת ציוד: confirmation', () => {
  it('shows exactly what will be added and sends nothing until it is confirmed', async () => {
    respond({
      '/api/items': { status: 200, body: [RIFLE] },
      'POST /api/intake': { status: 201, body: { serialsCreated: 1, serialsSkipped: 0, bulkItemsUpdated: 0 } },
    });
    render(
      <Provider store={store}>
        <ToastProvider>
          <MemoryRouter>
            <IntakePage />
          </MemoryRouter>
        </ToastProvider>
      </Provider>,
    );

    fireEvent.change(await screen.findAllByPlaceholderText(he.intake.itemSearchPlaceholder).then((l) => l[0] as HTMLElement), { target: { value: 'M-16' } });
    fireEvent.click((await screen.findAllByText('M-16'))[0] as HTMLElement);
    fireEvent.change(screen.getAllByPlaceholderText(he.intake.serialPlaceholder)[0] as HTMLElement, { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: he.intake.submit }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('M-16')).toBeTruthy();
    expect(within(dialog).getByText('12345')).toBeTruthy();
    expect(within(dialog).getByText(`${he.intake.confirm.onStockNow} 3`)).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: he.intake.confirm.go }));
    await screen.findByText(he.intake.submitted);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });
});
