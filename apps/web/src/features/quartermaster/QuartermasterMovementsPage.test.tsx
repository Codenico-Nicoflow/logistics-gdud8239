// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { he } from '../../i18n/he';
import type { QmLogRow } from '../../lib/types';
import { resetApi, respond } from '../../test/mockApi';
import { QuartermasterMovementsPage } from './QuartermasterMovementsPage';

const t = he.quartermaster.movements;

const NOW = new Date().toISOString();
const row = (over: Partial<QmLogRow>): QmLogRow => ({
  id: 'm1', kind: 'INTAKE', at: NOW, itemId: 'i1', itemName: 'ווסט לוחם', quantity: 5, reason: null, performedBy: 'דנה',
  soldierName: null, company: null, formId: null, formNo: null, formKind: null, ...over,
});
const ROWS: QmLogRow[] = [
  row({ id: 'm3', kind: 'ISSUE', soldierName: 'רון לוי', company: 'A', quantity: 2, formId: 'f1', formNo: 7, formKind: 'ISSUE' }),
  row({ id: 'm2', kind: 'WRITE_OFF', quantity: 1, reason: 'אבד באימון' }),
  row({ id: 'm1', kind: 'INTAKE', quantity: 5, reason: 'הגיע מהמחסן' }),
];

/** The query string of every request for the log, so a test can see what the screen asked for. */
const asked: URLSearchParams[] = [];

function show(rows: QmLogRow[] = ROWS): void {
  asked.length = 0;
  respond({
    '/api/companies': { status: 200, body: [{ id: 'c1', code: 'A', name: 'פלוגה א', sortOrder: 1, isActive: true }] },
    '/api/quartermaster/log': ({ search }) => {
      asked.push(search);
      return { status: 200, body: { rows, total: rows.length } };
    },
  });
  render(
    <Provider store={store}>
      <QuartermasterMovementsPage />
    </Provider>,
  );
}

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the אפסנאות movement report', () => {
  it('says plainly that it is the אפסנאות report and not the armory’s', async () => {
    show();
    expect(await screen.findByText(t.title)).toBeTruthy();
    expect(t.title).toContain('אפסנאות');
    expect(t.subtitle).toContain('הנשקיה');
  });

  it('lists the day’s events with their kind, item, quantity, who did it and why', async () => {
    show();
    expect(await screen.findByText('אבד באימון')).toBeTruthy();
    expect(screen.getAllByText(he.quartermaster.kind.WRITE_OFF).length).toBeGreaterThan(0);
    expect(screen.getByText('הגיע מהמחסן')).toBeTruthy();
    expect(screen.getAllByText('דנה').length).toBe(3);
    expect(screen.getByText(t.eventCount(3))).toBeTruthy();
  });

  it('shows the soldier and company on a signing, with the form to open for printing', async () => {
    show();
    expect(await screen.findByText('רון לוי')).toBeTruthy();
    expect(screen.getAllByText(/פלוגה א/).length).toBeGreaterThan(1);
    const link = screen.getByRole('link', { name: new RegExp(t.form(7)) }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/api/quartermaster/forms/f1/print');
  });

  it('asks for today by default, and for the chosen kind and search when they change', async () => {
    show();
    await screen.findByText(t.title);
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    expect(asked[0]?.get('from')).toBe(today);
    expect(asked[0]?.get('to')).toBe(today);
    fireEvent.change(screen.getByLabelText(t.kind), { target: { value: 'WRITE_OFF' } });
    await waitFor(() => expect(asked.some((q) => q.get('kind') === 'WRITE_OFF')).toBe(true));
    fireEvent.change(screen.getByPlaceholderText(t.searchPlaceholder), { target: { value: 'ווסט' } });
    await waitFor(() => expect(asked.some((q) => q.get('q') === 'ווסט' && q.get('kind') === 'WRITE_OFF')).toBe(true));
  });

  it('offers every kind, including the ones the armory does not have', async () => {
    show();
    const select = (await screen.findByLabelText(t.kind)) as HTMLSelectElement;
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    for (const k of ['INTAKE', 'WRITE_OFF', 'ISSUE', 'RETURN', 'OPENING'] as const) expect(options).toContain(he.quartermaster.kind[k]);
  });

  it('switches to a chosen day with a date field', async () => {
    show();
    await screen.findByText(t.title);
    fireEvent.click(screen.getByRole('tab', { name: he.dailyMovements.pickDate }));
    expect(screen.getAllByLabelText(/תאריך/).length).toBe(2);
  });

  it('says so when nothing happened in the period', async () => {
    show([]);
    expect(await screen.findByText(t.none)).toBeTruthy();
  });
});
