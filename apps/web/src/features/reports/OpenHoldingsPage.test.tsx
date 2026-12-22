// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { he } from '../../i18n/he';
import type { AuthUser, OpenHoldingsReport } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { OpenHoldingsPage } from './OpenHoldingsPage';

const t = he.openHoldings;

const REPORT: OpenHoldingsReport = {
  world: 'armory',
  company: '',
  onlySelected: false,
  companies: [{ code: 'A', name: 'פלוגה א' }, { code: 'B', name: 'פלוגה ב' }],
  generatedAt: '2026-12-20T10:00:00.000Z',
  totals: [
    { itemId: 'rifle', item: 'M-16', outstanding: 1, stored: 1, byCompany: { A: { outstanding: 1, stored: 1 } } },
    { itemId: 'strap', item: 'רצועה', outstanding: 4, stored: 0, byCompany: { A: { outstanding: 2, stored: 0 }, B: { outstanding: 2, stored: 0 } } },
  ],
  soldiers: [
    { id: 's1', name: 'דנה כהן', personalNumber: '1234567', company: 'A', isActive: true, outstanding: 2, stored: 1, lines: [{ itemId: 'rifle', item: 'M-16', serial: 'ABC-1', outstanding: 0, stored: 1 }, { itemId: 'strap', item: 'רצועה', serial: null, outstanding: 2, stored: 0 }] },
    { id: 's2', name: 'רון לוי', personalNumber: null, company: 'B', isActive: false, outstanding: 2, stored: 0, lines: [{ itemId: 'strap', item: 'רצועה', serial: null, outstanding: 2, stored: 0 }] },
  ],
};

function show(report: OpenHoldingsReport = REPORT): void {
  respond({ '/api/reports/open-holdings/armory': { status: 200, body: report } });
  render(
    <Provider store={store}>
      <OpenHoldingsPage world="armory" />
    </Provider>,
  );
}

beforeEach(() => resetApi());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('OpenHoldingsPage', () => {
  it('lists the items with how many are out, and nothing of a soldier until one is opened', async () => {
    show();
    expect(await screen.findByRole('button', { name: /M-16/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /רצועה/ })).toBeTruthy();
    expect(screen.getByText(t.pickItem)).toBeTruthy();
    expect(screen.queryByText('דנה כהן')).toBeNull();
  });

  it('opening an item lists everyone signed on it, by company, with the released set apart', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /רצועה/ }));
    expect(await screen.findByText(t.holdersOf('רצועה'))).toBeTruthy();
    expect(screen.getByText('דנה כהן')).toBeTruthy();
    expect(screen.getByText('רון לוי')).toBeTruthy();
    expect(screen.getByText(t.releasedSection(1))).toBeTruthy();
  });

  it('marks a stored item instead of counting it as outstanding', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /M-16/ }));
    await screen.findByText(t.holdersOf('M-16'));
    expect(screen.getByText('ABC-1')).toBeTruthy();
    expect(screen.getAllByText(t.storedTag).length).toBeGreaterThan(0);
  });

  it('the back button on a phone returns to the item list', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: /רצועה/ }));
    fireEvent.click(await screen.findByRole('button', { name: t.backToItems }));
    expect(await screen.findByText(t.pickItem)).toBeTruthy();
  });

  it('by soldier, shows each soldier with everything they hold', async () => {
    show();
    fireEvent.click(await screen.findByRole('tab', { name: t.bySoldier }));
    expect(await screen.findByText('דנה כהן')).toBeTruthy();
    expect(screen.getByText('ABC-1')).toBeTruthy();
    expect(screen.getByText(t.releasedSection(1))).toBeTruthy();
  });

  it('a search by מסד narrows the items to the ones it is on', async () => {
    show();
    await screen.findByRole('button', { name: /רצועה/ });
    fireEvent.change(screen.getByPlaceholderText(t.search), { target: { value: 'ABC' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: /רצועה/ })).toBeNull());
    expect(screen.getByRole('button', { name: /M-16/ })).toBeTruthy();
  });

  it('asks the API for one company when it is picked', async () => {
    show();
    await screen.findByRole('button', { name: /M-16/ });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'B' } });
    await waitFor(() => expect(calls.filter((c) => c.path === '/api/reports/open-holdings/armory').length).toBeGreaterThan(1));
  });

  it('offers one PDF per company, and only that company’s once it is picked', async () => {
    show();
    expect(await screen.findByRole('button', { name: t.pdfOf('פלוגה א') })).toBeTruthy();
    expect(screen.getByRole('button', { name: t.pdfOf('פלוגה ב') })).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'B' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: t.pdfOf('פלוגה א') })).toBeNull());
    expect(screen.getByRole('button', { name: t.pdfOf('פלוגה ב') })).toBeTruthy();
  });

  it('choosing soldiers turns the PDF into one file per company with just them', async () => {
    show();
    fireEvent.click(await screen.findByRole('tab', { name: t.bySoldier }));
    fireEvent.click(await screen.findByRole('checkbox', { name: t.selectSoldier('דנה כהן') }));
    expect(await screen.findByRole('button', { name: t.pdfOfChosen('פלוגה א', 1) })).toBeTruthy();
    // Nobody chosen in פלוגה ב, so it has no button while a selection is open.
    expect(screen.queryByRole('button', { name: t.pdfOf('פלוגה ב') })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.clearSelection(1) }));
    expect(await screen.findByRole('button', { name: t.pdfOf('פלוגה ב') })).toBeTruthy();
  });

  it('select all shown follows the search', async () => {
    show();
    fireEvent.click(await screen.findByRole('tab', { name: t.bySoldier }));
    fireEvent.change(screen.getByPlaceholderText(t.search), { target: { value: 'רון' } });
    fireEvent.click(await screen.findByRole('button', { name: t.selectShown(1) }));
    expect(await screen.findByRole('button', { name: t.pdfOfChosen('פלוגה ב', 1) })).toBeTruthy();
  });

  it('says so when nothing is signed', async () => {
    show({ ...REPORT, totals: [], soldiers: [] });
    expect(await screen.findByText(t.none)).toBeTruthy();
    expect(within(document.body).queryByRole('tab')).toBeNull();
  });
});

describe('both worlds', () => {
  const admin: AuthUser = { id: 'u', username: 'x', displayName: 'x', role: 'admin', companyScope: null, battalionId: 'b1', homeBattalionId: 'b1', actorId: null, isPlatformAdmin: false, armoryAccess: true, quartermasterAccess: true };
  const QM: OpenHoldingsReport = {
    ...REPORT,
    world: 'quartermaster',
    totals: [],
    soldiers: [{ id: 's1', name: 'דנה כהן', personalNumber: '1234567', company: 'A', isActive: true, outstanding: 1, stored: 0, lines: [{ itemId: 'helmet', item: 'קסדה', serial: null, outstanding: 1, stored: 0 }] }],
  };
  const open = (user?: AuthUser): void => {
    respond({
      '/api/reports/open-holdings/armory': { status: 200, body: REPORT },
      '/api/reports/open-holdings/quartermaster': { status: 200, body: QM },
      '/api/modules': { status: 200, body: { enabled: { companySplit: true, attendance: true, kits: true, quartermaster: true }, canChange: false } },
    });
    render(
      <Provider store={store}>
        <OpenHoldingsPage world="armory" user={user} />
      </Provider>,
    );
  };

  it('offers the toggle only to someone who works in both worlds', async () => {
    open({ ...admin, role: 'logistics', quartermasterAccess: false });
    await screen.findByRole('button', { name: /M-16/ });
    expect(screen.queryByRole('checkbox', { name: new RegExp(t.alsoOther(t.worlds.quartermaster)) })).toBeNull();
  });

  it('shows each soldier with a band per world, and an empty world says so', async () => {
    open(admin);
    fireEvent.click(await screen.findByRole('checkbox', { name: new RegExp(t.alsoOther(t.worlds.quartermaster)) }));
    fireEvent.click(await screen.findByRole('tab', { name: t.bySoldier }));
    expect(await screen.findByText('קסדה')).toBeTruthy();
    expect(screen.getAllByText(t.worlds.armory).length).toBeGreaterThan(0);
    // רון לוי holds only armory gear.
    expect(screen.getByText(t.nothingIn(t.worlds.quartermaster))).toBeTruthy();
  });

  it('the files become the combined ones', async () => {
    open(admin);
    fireEvent.click(await screen.findByRole('checkbox', { name: new RegExp(t.alsoOther(t.worlds.quartermaster)) }));
    expect(await screen.findByRole('button', { name: t.pdfOfBoth('פלוגה א') })).toBeTruthy();
  });
});
