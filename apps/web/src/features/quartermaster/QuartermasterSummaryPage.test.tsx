// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { QmCount, QmCountListRow, QmSummary } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { QuartermasterSummaryPage } from './QuartermasterSummaryPage';

const t = he.quartermaster.summary;

const ME = { id: 'u1', username: 'x', displayName: 'x', role: 'logistics', companyScope: null, battalionId: 'b1', homeBattalionId: 'b1', actorId: null, isPlatformAdmin: false, armoryAccess: false, quartermasterAccess: true };

const SUMMARY: QmSummary = {
  companies: [{ code: 'A', name: 'פלוגה א' }, { code: 'B', name: 'פלוגה ב' }],
  rows: [
    { itemId: 'vest', name: 'ווסט לוחם', unitOfMeasure: "יח'", isActive: true, stockQty: 10, heldQty: 5, availableQty: 5, byCompany: { A: 3, B: 2 }, last: { countId: 'c1', countedAt: '2026-11-20T08:00:00.000Z', counted: 4, gap: -1 } },
    { itemId: 'helmet', name: 'קסדה ב׳', unitOfMeasure: "יח'", isActive: true, stockQty: 6, heldQty: 1, availableQty: 5, byCompany: { A: 1 }, last: null },
  ],
};
const savedCount: QmCount = {
  id: 'c9', countedAt: '2026-11-29T09:00:00.000Z', countedByName: 'x', notes: null,
  lines: [{ id: 'l1', itemId: 'vest', itemNameSnapshot: 'ווסט לוחם', stockSnapshot: 10, heldSnapshot: 5, counted: 4, gap: -1, note: null }],
};
const HISTORY: QmCountListRow[] = [
  { id: 'c1', countedAt: '2026-11-20T08:00:00.000Z', countedByName: 'דנה', notes: 'בוקר', itemCount: 2, gapCount: 1, totalGap: -1 },
  { id: 'c0', countedAt: '2026-11-10T08:00:00.000Z', countedByName: 'רון', notes: null, itemCount: 2, gapCount: 0, totalGap: 0 },
];

function show(extra: Parameters<typeof respond>[0] = {}): void {
  respond({
    '/api/auth/me': { status: 200, body: { user: ME } },
    '/api/quartermaster/summary': { status: 200, body: SUMMARY },
    '/api/quartermaster/counts': { status: 200, body: { total: HISTORY.length, rows: HISTORY } },
    '/api/quartermaster/counts/c1': { status: 200, body: { ...savedCount, id: 'c1', countedByName: 'דנה' } },
    ...extra,
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter>
          <QuartermasterSummaryPage />
        </MemoryRouter>
      </ToastProvider>
    </Provider>,
  );
}

// Every item is drawn twice (a card for a phone, a row for a desk), so queries take the first of each.
const field = (name: string): HTMLInputElement => screen.getAllByLabelText(`${t.counted}: ${name}`)[0] as HTMLInputElement;
const save = (): HTMLButtonElement => screen.getByRole('button', { name: t.save }) as HTMLButtonElement;

beforeEach(() => {
  resetApi();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the summary', () => {
  it('shows מצבה, what each company holds and what is held in all', async () => {
    show();
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    const row = within(table).getByText('ווסט לוחם').closest('tr') as HTMLElement;
    for (const n of ['10', '3', '2', '5']) expect(within(row).getAllByText(n).length).toBeGreaterThan(0);
    expect(within(table).getByText('פלוגה א')).toBeTruthy();
    expect(within(row).getByText(t.lastValue(4, '20.11'))).toBeTruthy();
    expect(within(table).getByText(t.neverCounted)).toBeTruthy();
  });

  it('does not show a "on the shelf according to the books" column or figure, on a desk or a phone', async () => {
    show();
    await screen.findAllByRole('table');
    expect(screen.queryByText(/על המדף לפי הספרים/)).toBeNull();
    expect(screen.queryByText(/לפי הספרים/)).toBeNull();
    expect(screen.getAllByRole('columnheader')).toHaveLength(2 + SUMMARY.companies.length + 1 + 1 + 1 + 1 + 1 + 1 - 1);
  });

  it('filters by name', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.change(screen.getByPlaceholderText(t.searchPlaceholder), { target: { value: 'קסדה' } });
    await waitFor(() => expect(screen.queryAllByText('ווסט לוחם')).toHaveLength(0));
    expect(screen.getAllByText('קסדה ב׳').length).toBeGreaterThan(0);
  });
});

describe('counting', () => {
  it('shows the gap at once: counted plus held, less מצבה', async () => {
    show();
    await screen.findAllByRole('table');
    expect(save().disabled).toBe(true);
    fireEvent.change(field('ווסט לוחם'), { target: { value: '4' } });
    expect(screen.getAllByText(t.missing(1)).length).toBeGreaterThan(0);
    fireEvent.change(field('קסדה ב׳'), { target: { value: '5' } });
    expect(screen.getAllByText(t.ok).length).toBeGreaterThan(0);
    fireEvent.change(field('קסדה ב׳'), { target: { value: '7' } });
    expect(screen.getAllByText(t.surplus(2)).length).toBeGreaterThan(0);
  });

  it('sums up what has been counted and how many gaps there are', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.change(field('ווסט לוחם'), { target: { value: '4' } });
    fireEvent.change(field('קסדה ב׳'), { target: { value: '5' } });
    expect(screen.getByText(t.countedItems(2))).toBeTruthy();
    expect(screen.getByText(t.withGaps(1))).toBeTruthy();
    expect(save().disabled).toBe(false);
  });

  it('keeps only digits in a quantity', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.change(field('ווסט לוחם'), { target: { value: '4a.5' } });
    expect(field('ווסט לוחם').value).toBe('45');
  });

  it('saves just the items counted, with their notes, and starts clean afterwards', async () => {
    show({ 'POST /api/quartermaster/counts': { status: 201, body: savedCount } });
    await screen.findAllByRole('table');
    fireEvent.change(field('ווסט לוחם'), { target: { value: '4' } });
    fireEvent.change(screen.getAllByLabelText(`${t.note}: ווסט לוחם`)[0] as HTMLElement, { target: { value: 'ארגז פתוח' } });
    fireEvent.change(screen.getByLabelText(new RegExp(t.notes)), { target: { value: 'בוקר' } });
    fireEvent.click(save());
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ lines: [{ itemId: 'vest', counted: 4, note: 'ארגז פתוח' }], notes: 'בוקר' });
    await waitFor(() => expect(field('ווסט לוחם').value).toBe(''));
    expect(window.localStorage.getItem('qm-count-draft:b1:u1')).toBeNull();
  });

  it('keeps an unsaved count on the device and brings it back', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.change(field('ווסט לוחם'), { target: { value: '4' } });
    await waitFor(() => expect(window.localStorage.getItem('qm-count-draft:b1:u1')).toContain('"vest":"4"'));
    cleanup();
    resetApi();
    show();
    await screen.findAllByRole('table');
    await waitFor(() => expect(field('ווסט לוחם').value).toBe('4'));
  });

  it('clears what has been entered', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.change(field('ווסט לוחם'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: t.clear }));
    expect(field('ווסט לוחם').value).toBe('');
    expect(save().disabled).toBe(true);
  });

  it('says what the server refused and keeps the count', async () => {
    show({ 'POST /api/quartermaster/counts': { status: 400, body: { message: 'יש לספור לפחות פריט אחד' } } });
    await screen.findAllByRole('table');
    fireEvent.change(field('ווסט לוחם'), { target: { value: '4' } });
    fireEvent.click(save());
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(field('ווסט לוחם').value).toBe('4');
  });
});

describe('the history', () => {
  it('lists the counts with who counted and whether there were gaps, and opens one with its lines', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.click(screen.getByRole('tab', { name: t.viewHistory }));
    expect(await screen.findByText(t.history.by('דנה'), { exact: false })).toBeTruthy();
    expect(screen.getByText(t.withGaps(1))).toBeTruthy();
    expect(screen.getByText(t.history.none)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: t.history.open })[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('ווסט לוחם')).toBeTruthy();
    expect(within(dialog).getByText(t.missing(1))).toBeTruthy();
  });

  it('opens a count with the problems first, what was found against what was expected, and the remarks in plain view', async () => {
    const line = (id: string, name: string, counted: number, stock: number, held: number, note: string | null) => ({
      id, itemId: id, itemNameSnapshot: name, stockSnapshot: stock, heldSnapshot: held, counted, gap: counted + held - stock, note,
    });
    show({
      '/api/quartermaster/counts/c1': {
        status: 200,
        body: {
          id: 'c1', countedAt: '2026-12-02T17:53:00.000Z', countedByName: 'דנה', notes: 'נספר בערב, אחרי החלפת משמרת',
          lines: [line('ok', 'ברכיות', 281, 348, 67, null), line('miss', 'וסט לוחם', 48, 161, 112, '1 אצל שונם'), line('plus', 'קסדה ג׳', 12, 82, 71, null)],
        },
      },
    });
    await screen.findAllByRole('table');
    fireEvent.click(screen.getByRole('tab', { name: t.viewHistory }));
    fireEvent.click((await screen.findAllByRole('button', { name: t.history.open }))[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    const d = t.history.detail;
    // The remark on the count and on the line are shown with their own labels, not as stray grey text.
    expect(await within(dialog).findByText('נספר בערב, אחרי החלפת משמרת')).toBeTruthy();
    expect(within(dialog).getByText('1 אצל שונם')).toBeTruthy();
    // Missing first, then surplus, then what matched.
    const names = within(dialog).getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(names[0]).toContain('וסט לוחם');
    expect(names[1]).toContain('קסדה ג׳');
    expect(names[2]).toContain('ברכיות');
    // What was found on the shelf against what the books expected there: 161 − 112 = 49 expected, 48 found.
    expect(within(dialog).getByText(d.expectedHow(161, 112))).toBeTruthy();
    expect(within(dialog).getByText(t.missing(1))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('radio', { name: d.onlyGaps(2) }));
    expect(within(dialog).queryByText('ברכיות')).toBeNull();
  });

  it('says so when nothing has been counted yet', async () => {
    show({ '/api/quartermaster/counts': { status: 200, body: { total: 0, rows: [] } } });
    await screen.findAllByRole('table');
    fireEvent.click(screen.getByRole('tab', { name: t.viewHistory }));
    expect(await screen.findByText(t.history.empty)).toBeTruthy();
  });
});
