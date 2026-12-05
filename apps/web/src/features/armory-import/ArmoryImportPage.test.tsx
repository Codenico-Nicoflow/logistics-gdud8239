// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { ArmoryImportPlan } from '../../lib/types';
import { resetApi, respond } from '../../test/mockApi';
import { ArmoryImportPage } from './ArmoryImportPage';

const t = he.armoryImport;

const PLAN: ArmoryImportPlan = {
  sheetName: 'צלמ',
  totals: { rows: 10, skippedRows: 1, soldiersInFile: 3, soldiersNew: 0, soldiersChanged: 1, adds: 2, returns: 1, receipts: 0, unchanged: 5, flagged: 0 },
  changes: [
    {
      name: 'דנה כהן',
      company: 'A',
      status: 'existing',
      adds: [{ item: 'M-4', serial: '111', quantity: 1 }],
      returns: [{ item: 'M5', serial: null, quantity: 1 }],
      receipts: 0,
    },
  ],
  unknownItems: [{ name: 'לאופולד 40', rows: 1 }],
  unmatchedSoldiers: [],
  problems: [{ level: 'warning', text: 'סוג פריט לא מוכר' }],
  returnShare: { units: 1, ofUnits: 10 },
  needsPhrase: false,
  hasReceiptColumn: true,
  review: { total: 0, added: 0, closed: 0 },
};
const BIG: ArmoryImportPlan = { ...PLAN, needsPhrase: true, returnShare: { units: 40, ofUnits: 50 } };
const NOTHING: ArmoryImportPlan = { ...PLAN, changes: [], totals: { ...PLAN.totals, adds: 0, returns: 0, soldiersChanged: 0 } };
const BLOCKED: ArmoryImportPlan = { ...PLAN, problems: [{ level: 'blocking', text: 'לא הקובץ הנכון' }] };

// The mock records paths only, so the query string (fingerprint, confirm) is captured by the route itself.
let queries: URLSearchParams[] = [];

function show(plan: ArmoryImportPlan): void {
  queries = [];
  respond({
    '/api/companies': { status: 200, body: [{ id: 'c1', code: 'A', name: 'פלוגה א', sortOrder: 1, isActive: true }] },
    'POST /api/armory-import': ({ search }) => {
      queries.push(search);
      return { status: 201, body: { plan, fingerprint: 'fp123', result: { soldiersCreated: 0, added: 2, returned: 1, receipts: 0, flagged: 0, review: 0 } } };
    },
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter>
          <ArmoryImportPage />
        </MemoryRouter>
      </ToastProvider>
    </Provider>,
  );
}

const pick = (): void => {
  fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['{}'], 'צלם.xlsx')] } });
};
const check = (): HTMLButtonElement => screen.getByRole('button', { name: t.check }) as HTMLButtonElement;
const commits = (): URLSearchParams[] => queries.filter((q) => q.get('commit') === 'true');

beforeEach(resetApi);
afterEach(cleanup);

describe('armory import page', () => {
  it('offers nothing until a file is chosen, and refuses a non-xlsx file', () => {
    show(PLAN);
    expect(check().disabled).toBe(true);
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'a.csv')] } });
    expect(screen.getByRole('alert').textContent).toBe(t.onlyXlsx);
    expect(check().disabled).toBe(true);
  });

  it('previews what would be signed and credited per soldier, without writing', async () => {
    show(PLAN);
    pick();
    fireEvent.click(check());
    expect(await screen.findByText('דנה כהן')).toBeTruthy();
    expect(screen.getByText('M-4 111')).toBeTruthy();
    expect(screen.getByText('M5')).toBeTruthy();
    expect(screen.getByText('לאופולד 40')).toBeTruthy();
    expect(queries).toHaveLength(1);
    expect(commits()).toHaveLength(0);
  });

  it('commits with the preview fingerprint and shows the result', async () => {
    show(PLAN);
    pick();
    fireEvent.click(check());
    fireEvent.click(await screen.findByRole('button', { name: t.sync }));
    fireEvent.click((await screen.findAllByRole('button', { name: t.sync }))[1] as HTMLElement);
    await waitFor(() => expect(commits().map((q) => q.get('fingerprint'))).toEqual(['fp123']));
    expect(commits()[0]?.get('confirm')).toBeNull();
    expect((await screen.findAllByText(t.done)).length).toBeGreaterThan(0);
  });

  it('previews again only for a stale preview, and shows any other refusal as the server wrote it', async () => {
    let refusal: { code?: string; message: string } = { message: 'ערך שחייב להיות ייחודי כבר קיים' };
    show(PLAN);
    respond({
      '/api/companies': { status: 200, body: [] },
      'POST /api/armory-import': ({ search }) => {
        queries.push(search);
        return search.get('commit') ? { status: 409, body: refusal } : { status: 201, body: { plan: PLAN, fingerprint: 'fp123' } };
      },
    });
    pick();
    fireEvent.click(check());
    const confirmTwice = async (): Promise<void> => {
      fireEvent.click(await screen.findByRole('button', { name: t.sync }));
      fireEvent.click((await screen.findAllByRole('button', { name: t.sync }))[1] as HTMLElement);
    };
    await confirmTwice();
    expect(await screen.findByText(refusal.message)).toBeTruthy();
    const previews = (): number => queries.filter((q) => !q.get('commit')).length;
    expect(previews()).toBe(1);
    expect(screen.queryByText(t.stale)).toBeNull();

    refusal = { code: 'ARMORY_IMPORT_STALE', message: 'השתנה' };
    await confirmTwice();
    expect(await screen.findByText(t.stale)).toBeTruthy();
    await waitFor(() => expect(previews()).toBe(2));
  });

  it('asks for the typed word when the sync would credit a large share, and sends it', async () => {
    show(BIG);
    pick();
    fireEvent.click(check());
    fireEvent.click(await screen.findByRole('button', { name: t.sync }));
    const confirmBtn = (await screen.findAllByRole('button', { name: t.sync }))[1] as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(new RegExp(t.phrase)), { target: { value: t.phrase } });
    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(commits()[0]?.get('confirm')).toBe(t.phrase));
  });

  it('turns the button off when nothing would change, or when something blocks the import', async () => {
    show(NOTHING);
    pick();
    fireEvent.click(check());
    expect(await screen.findByText(t.noChanges)).toBeTruthy();
    expect((screen.getByRole('button', { name: t.sync }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    resetApi();
    show(BLOCKED);
    pick();
    fireEvent.click(check());
    expect(await screen.findByText('לא הקובץ הנכון')).toBeTruthy();
    expect((screen.getByRole('button', { name: t.sync }) as HTMLButtonElement).disabled).toBe(true);
  });
});
