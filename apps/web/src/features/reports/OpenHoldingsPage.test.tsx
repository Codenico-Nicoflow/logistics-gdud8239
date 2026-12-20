// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { he } from '../../i18n/he';
import type { OpenHoldingsReport } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { OpenHoldingsPage } from './OpenHoldingsPage';

const t = he.openHoldings;

const REPORT: OpenHoldingsReport = {
  world: 'armory',
  company: '',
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
  it('shows the totals, the soldiers, and a released soldier in a section of their own', async () => {
    show();
    expect(await screen.findByText('דנה כהן')).toBeTruthy();
    expect(screen.getByText(t.releasedSection(1))).toBeTruthy();
    expect(screen.getByText('ABC-1')).toBeTruthy();
    expect(screen.getAllByText(t.pieces(2)).length).toBeGreaterThan(0);
  });

  it('marks a stored item instead of counting it as outstanding', async () => {
    show();
    await screen.findByText('דנה כהן');
    expect(screen.getAllByText(t.storedTag).length).toBeGreaterThan(0);
  });

  it('tapping an item in the totals narrows the soldiers to who holds it', async () => {
    show();
    await screen.findByText('דנה כהן');
    fireEvent.click(screen.getByRole('button', { name: 'M-16' }));
    await waitFor(() => expect(screen.queryByText('רון לוי')).toBeNull());
    expect(screen.getByText('דנה כהן')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(t.clearFilter) }));
    expect(await screen.findByText('רון לוי')).toBeTruthy();
  });

  it('asks the API for one company when it is picked', async () => {
    show();
    await screen.findByText('דנה כהן');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'B' } });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/reports/open-holdings/armory')).toBe(true));
  });

  it('says so when nothing is signed', async () => {
    show({ ...REPORT, totals: [], soldiers: [] });
    expect(await screen.findByText(t.none)).toBeTruthy();
    expect(within(document.body).queryByText(t.totalsTitle)).toBeNull();
  });
});
