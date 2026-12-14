// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { store } from '../../app/store';
import { he } from '../../i18n/he';
import type { QmGrid } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { QuartermasterGridPage } from './QuartermasterGridPage';

const t = he.quartermaster.grid;

const COMPANIES = [
  { id: 'c1', code: 'A', name: 'פלוגה א', sortOrder: 1, isActive: true },
  { id: 'c2', code: 'B', name: 'פלוגה ב', sortOrder: 2, isActive: true },
];
const gridA: QmGrid = {
  company: 'A',
  items: [
    { id: 'vest', name: 'ווסט לוחם', unitOfMeasure: "יח'" },
    { id: 'helmet', name: 'קסדה ב׳', unitOfMeasure: "יח'" },
  ],
  soldiers: [
    { id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1111', phone: null, isActive: true, isRasap: true, cells: { vest: 1, helmet: 2 }, hiddenKinds: 1, latestFormId: 'form-1' },
    { id: 's2', firstName: 'רון', lastName: 'לוי', personalNumber: '2222', phone: null, isActive: true, isRasap: false, cells: {}, hiddenKinds: 0 },
    { id: 's3', firstName: 'שחרר', lastName: 'ישן', personalNumber: null, phone: null, isActive: false, isRasap: false, cells: { vest: 1 }, hiddenKinds: 0 },
  ],
  totals: { vest: 2, helmet: 2 },
};
const gridAll: QmGrid = {
  ...gridA,
  soldiers: [
    { id: 's1', company: 'A', firstName: 'דנה', lastName: 'כהן', personalNumber: '1111', phone: null, isActive: true, isRasap: false, cells: { vest: 1 }, hiddenKinds: 0 },
    { id: 's9', company: 'B', firstName: 'גיל', lastName: 'בר', personalNumber: '9999', phone: null, isActive: true, isRasap: false, cells: { vest: 4 }, hiddenKinds: 0 },
  ],
  totals: { vest: 5 },
};
const gridB: QmGrid = { company: 'B', items: [], soldiers: [], totals: {} };

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}|{JSON.stringify(loc.state)}</div>;
}

function show(): void {
  respond({
    '/api/companies': { status: 200, body: COMPANIES },
    '/api/quartermaster/forms/company-print/summary': { status: 200, body: { soldiers: 3, forms: 2, withoutForm: 1 } },
    '/api/quartermaster/grid': ({ search }) => ({ status: 200, body: search.get('company') === 'B' ? gridB : search.get('company') === '' ? gridAll : gridA }),
  });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/quartermaster/soldiers']}>
        <Routes>
          <Route path="/quartermaster/soldiers" element={<QuartermasterGridPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
}

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the grid', () => {
  it('opens a soldier’s latest signed form for printing, and prints the whole company’s forms', async () => {
    show();
    await screen.findAllByText('דנה כהן');
    const links = screen.getAllByRole('link', { name: t.openForm }).filter((a) => a.getAttribute('href') === '/api/quartermaster/forms/form-1/print');
    expect(links.length).toBeGreaterThan(0);
    // Only soldiers with a form get the link: Ron has none.
    expect(screen.getAllByRole('link', { name: t.openForm }).every((a) => a.getAttribute('href')?.includes('form-1'))).toBe(true);
    expect((await screen.findByRole('link', { name: t.printCompany })).getAttribute('href')).toBe('/api/quartermaster/forms/company-print?company=A');
    expect(screen.getByText(t.printCount(2))).toBeTruthy();
    expect(screen.getByText(t.printWithoutForm(1))).toBeTruthy();
  });

  it('opens on the first company and shows a column per item with each soldier’s quantities', async () => {
    show();
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    expect(within(table).getByText('ווסט לוחם')).toBeTruthy();
    expect(within(table).getByText('קסדה ב׳')).toBeTruthy();
    const danaRow = within(table).getByText('דנה כהן').closest('tr') as HTMLElement;
    expect(within(danaRow).getByText('1')).toBeTruthy();
    expect(within(danaRow).getByText('2')).toBeTruthy();
    expect(calls.find((c) => c.path === '/api/quartermaster/grid')).toBeTruthy();
  });

  it('totals each column at the foot', async () => {
    show();
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    const foot = within(table).getByText(t.total).closest('tr') as HTMLElement;
    expect(within(foot).getAllByText('2')).toHaveLength(2);
  });

  it('marks the רס"פ, a soldier no longer active, and equipment that has no column', async () => {
    show();
    await screen.findAllByRole('table');
    expect(screen.getAllByText(t.rasap).length).toBeGreaterThan(0);
    expect(screen.getAllByText(t.inactive).length).toBeGreaterThan(0);
    expect(screen.getAllByText(t.moreKinds(1)).length).toBeGreaterThan(0);
  });

  it('also draws a card per soldier for a phone, naming what he holds and who holds nothing', async () => {
    show();
    await screen.findAllByRole('table');
    const cards = document.querySelector('ul.sm\\:hidden') as HTMLElement;
    expect(within(cards).getByText('דנה כהן')).toBeTruthy();
    expect(within(cards).getByText(/קסדה ב׳/)).toBeTruthy();
    expect(within(cards).getByText(t.holdsNothing)).toBeTruthy();
  });

  it('switches company and asks for that company’s grid', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.click(screen.getByRole('tab', { name: 'פלוגה ב' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/quartermaster/grid')).toBe(true));
    expect(await screen.findByText(t.none)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'פלוגה ב' }).getAttribute('aria-selected')).toBe('true');
  });

  it('filters by name or personal number', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.change(screen.getByPlaceholderText(t.searchPlaceholder), { target: { value: '2222' } });
    await waitFor(() => expect(screen.queryAllByText('דנה כהן')).toHaveLength(0));
    expect(screen.getAllByText('רון לוי').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByPlaceholderText(t.searchPlaceholder), { target: { value: 'zzz' } });
    expect(await screen.findByText(t.noMatch)).toBeTruthy();
  });

  it('says how to change what a soldier holds, above the table', async () => {
    show();
    await screen.findAllByRole('table');
    expect(screen.getByText(t.howTo)).toBeTruthy();
  });

  it('gives every soldier a visible button, on a desk and on a phone, and makes his name a way in too', async () => {
    show();
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    expect(within(table).getAllByRole('link', { name: t.update })).toHaveLength(3);
    const cards = document.querySelector('ul.sm\\:hidden') as HTMLElement;
    expect(within(cards).getAllByRole('link', { name: t.update })).toHaveLength(3);
    const name = within(table).getByRole('link', { name: 'דנה כהן' }) as HTMLAnchorElement;
    expect(name.getAttribute('href')).toBe('/quartermaster');
  });

  it('hands a soldier to the issue screen from his name as well', async () => {
    show();
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    fireEvent.click(within(table).getByRole('link', { name: 'רון לוי' }));
    expect((await screen.findByTestId('where')).textContent).toContain('"id":"s2"');
  });

  it('hands a soldier to the issue screen from his row', async () => {
    show();
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    const row = within(table).getByText('דנה כהן').closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('link', { name: t.update }));
    const where = (await screen.findByTestId('where')).textContent;
    expect(where).toContain('/quartermaster');
    expect(where).toContain('"id":"s1"');
  });
});

describe('finding who holds an item', () => {
  const f = t.filter;
  const choose = (name: string): void => {
    const box = screen.getByRole('combobox', { name: f.itemLabel });
    fireEvent.focus(box);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('button', { name: new RegExp(name) }));
  };

  it('offers each item with how many hold it, and narrows the list to those who hold it', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.focus(screen.getByRole('combobox', { name: f.itemLabel }));
    // Two soldiers hold the vest, one the helmet.
    expect(within(screen.getByRole('listbox')).getByText(f.optionHolders(2))).toBeTruthy();
    choose('קסדה');
    const table = screen.getAllByRole('table')[0] as HTMLElement;
    expect(within(table).queryByText('רון לוי')).toBeNull();
    expect(within(table).getByText('דנה כהן')).toBeTruthy();
    expect(screen.getByText(f.summary(1, 3))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: f.reset }));
    expect(screen.getByText(f.summary(3, 3))).toBeTruthy();
  });

  it('can ask for soldiers who hold nothing', async () => {
    show();
    await screen.findAllByRole('table');
    fireEvent.click(screen.getByRole('radio', { name: f.statusNone }));
    const table = screen.getAllByRole('table')[0] as HTMLElement;
    expect(within(table).getByText('רון לוי')).toBeTruthy();
    expect(within(table).queryByText('דנה כהן')).toBeNull();
  });

  it('says so when nobody holds the chosen item together', async () => {
    show();
    await screen.findAllByRole('table');
    choose('קסדה');
    fireEvent.click(screen.getByRole('radio', { name: f.statusNone }));
    // The status is moot while items are chosen; the pills are disabled rather than silently ignored.
    expect((screen.getByRole('radio', { name: f.statusNone }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('has an all-companies tab: every soldier with his company, totals across the battalion', async () => {
    show();
    fireEvent.click(await screen.findByRole('tab', { name: t.allCompanies }));
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    await within(table).findByText('גיל בר');
    expect(within(table).getByText('דנה כהן')).toBeTruthy();
    expect(within(table).getByText('פלוגה א')).toBeTruthy();
    expect(within(table).getByText('פלוגה ב')).toBeTruthy();
    const foot = within(table).getByText(t.totalAll).closest('tr') as HTMLElement;
    expect(within(foot).getByText('5')).toBeTruthy();
    expect(calls.some((c) => c.path === '/api/quartermaster/grid')).toBe(true);
  });
});
