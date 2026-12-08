// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { QmItem, QmMovement } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { QuartermasterCatalogPage } from './QuartermasterCatalogPage';

const t = he.quartermaster;

const item = (over: Partial<QmItem> = {}): QmItem => ({
  id: 'i1', name: 'ווסט לוחם', unitOfMeasure: "יח'", showInGrid: true, stockQty: 40, isActive: true, heldQty: 0, availableQty: over.stockQty ?? 40, ...over,
});

function show(canManage: boolean, items: QmItem[] = [item(), item({ id: 'i2', name: 'שולחן', showInGrid: false, stockQty: 0 })], extra: Parameters<typeof respond>[0] = {}): void {
  respond({
    '/api/quartermaster/items': { status: 200, body: items },
    ...extra,
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <QuartermasterCatalogPage canManage={canManage} />
      </ToastProvider>
    </Provider>,
  );
}

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Every item is drawn twice (a card for a phone, a row for a desk), so queries take the first of each.
const first = (name: string | RegExp): HTMLElement => screen.getAllByRole('button', { name })[0] as HTMLElement;

describe('the catalog', () => {
  it('lists items with their מצבה and unit, and says which ones have a grid column', async () => {
    show(true);
    expect((await screen.findAllByText('ווסט לוחם')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('40').length).toBeGreaterThan(0);
    expect(screen.getAllByText(t.inGrid).length).toBeGreaterThan(0);
  });

  it('filters by name', async () => {
    show(true);
    await screen.findAllByText('ווסט לוחם');
    fireEvent.change(screen.getByPlaceholderText(t.searchPlaceholder), { target: { value: 'שולחן' } });
    await waitFor(() => expect(screen.queryAllByText('ווסט לוחם')).toHaveLength(0));
    expect(screen.getAllByText('שולחן').length).toBeGreaterThan(0);
  });

  it('gives admin the add and edit controls and logistics only receive, write off and history', async () => {
    show(false);
    await screen.findAllByText('ווסט לוחם');
    expect(screen.queryByRole('button', { name: t.add })).toBeNull();
    expect(screen.queryAllByRole('button', { name: t.edit })).toHaveLength(0);
    expect(screen.getAllByRole('button', { name: t.intake }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: t.history }).length).toBeGreaterThan(0);
  });

  it('cannot write off an item with nothing in stock', async () => {
    show(true);
    await screen.findAllByText('שולחן');
    const empty = screen.getAllByRole('button', { name: t.writeOff }).filter((b) => (b as HTMLButtonElement).disabled);
    expect(empty.length).toBeGreaterThan(0);
  });
});

describe('קליטה and גריעה', () => {
  it('receives a quantity', async () => {
    show(false, undefined, {
      'POST /api/quartermaster/items/i1/intake': ({ body }) => ({ status: 201, body: { ...item(), stockQty: 40 + (body as { quantity: number }).quantity } }),
    });
    await screen.findAllByText('ווסט לוחם');
    fireEvent.click(first(t.intake));
    fireEvent.change(await screen.findByLabelText(new RegExp(t.quantityDialog.quantity)), { target: { value: '12' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t.intake }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ quantity: 12 });
  });

  it('will not write off more than is in stock, nor without a reason', async () => {
    show(false);
    await screen.findAllByText('ווסט לוחם');
    fireEvent.click(first(t.writeOff));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: t.writeOff }) as HTMLButtonElement;
    fireEvent.change(within(dialog).getByLabelText(new RegExp(t.quantityDialog.quantity)), { target: { value: '41' } });
    fireEvent.change(within(dialog).getByLabelText(new RegExp(t.quantityDialog.reason)), { target: { value: 'אבד' } });
    expect(within(dialog).getByText(t.quantityDialog.tooMany(40))).toBeTruthy();
    expect(submit.disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText(new RegExp(t.quantityDialog.quantity)), { target: { value: '5' } });
    fireEvent.change(within(dialog).getByLabelText(new RegExp(t.quantityDialog.reason)), { target: { value: '' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(new RegExp(t.quantityDialog.reason)), { target: { value: 'אבד באימון' } });
    expect(submit.disabled).toBe(false);
  });

  it('shows the history with who did what', async () => {
    const moves: QmMovement[] = [
      { id: 'm2', itemId: 'i1', itemNameSnapshot: 'ווסט לוחם', kind: 'WRITE_OFF', quantity: 3, reason: 'בלה', actorNameSnapshot: 'דנה', at: '2026-11-02T10:00:00.000Z' },
      { id: 'm1', itemId: 'i1', itemNameSnapshot: 'ווסט לוחם', kind: 'OPENING', quantity: 43, reason: null, actorNameSnapshot: 'דנה', at: '2026-11-01T10:00:00.000Z' },
    ];
    show(false, undefined, { '/api/quartermaster/movements': { status: 200, body: moves } });
    await screen.findAllByText('ווסט לוחם');
    fireEvent.click(first(t.history));
    expect(await screen.findByText('בלה')).toBeTruthy();
    expect(screen.getAllByText(t.historyDialog.by('דנה'), { exact: false }).length).toBe(2);
  });
});

describe('adding an item', () => {
  it('sends the name, unit, grid flag and opening stock', async () => {
    show(true, undefined, {
      'POST /api/quartermaster/items': ({ body }) => ({ status: 201, body: { ...item({ id: 'i3' }), ...(body as object) } }),
    });
    await screen.findAllByText('ווסט לוחם');
    fireEvent.click(screen.getByRole('button', { name: t.add }));
    fireEvent.change(await screen.findByLabelText(new RegExp(t.itemDialog.name)), { target: { value: 'קסדה ב׳' } });
    fireEvent.change(screen.getByLabelText(new RegExp(t.itemDialog.openingQty)), { target: { value: '30' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: he.common.save }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'קסדה ב׳', unitOfMeasure: "יח'", showInGrid: true, openingQty: 30 });
  });

  it('will not save without a name', async () => {
    show(true);
    await screen.findAllByText('ווסט לוחם');
    fireEvent.click(screen.getByRole('button', { name: t.add }));
    await screen.findByRole('dialog');
    expect((within(screen.getByRole('dialog')).getByRole('button', { name: he.common.save }) as HTMLButtonElement).disabled).toBe(true);
  });
});
