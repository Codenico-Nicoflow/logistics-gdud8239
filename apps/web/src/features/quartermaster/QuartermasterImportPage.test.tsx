// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { QmImportPlan } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { QuartermasterImportPage } from './QuartermasterImportPage';

const t = he.quartermaster.import;

const PLAN: QmImportPlan = {
  items: [
    { name: 'ווסט לוחם', stock: 30, isNew: true, showInGrid: true },
    { name: 'שולחן', stock: 3, isNew: false, showInGrid: false },
  ],
  soldiers: [
    { company: 'A', name: 'דנה כהן', soldierId: 's1', create: null, status: 'import', lines: [{ item: 'ווסט לוחם', quantity: 2, note: null }] },
    { company: 'A', name: 'זר זר', soldierId: null, create: null, status: 'unmatched', lines: [{ item: 'ווסט לוחם', quantity: 1, note: null }] },
    { company: 'A', name: 'חתום חתום', soldierId: 's3', create: null, status: 'has-equipment', lines: [{ item: 'ווסט לוחם', quantity: 1, note: null }] },
  ],
  rasaps: [{ company: 'A', name: 'אלון חגי', soldierId: 's9', willSet: true }],
  newCompanies: [],
  problems: [{ level: 'warning', text: '1 חיילים עם ציוד בקובץ לא נמצאו באפליקציה' }],
  totals: { itemsNew: 1, itemsExisting: 1, itemsReordered: 0, companiesCreated: 0, soldiersCreated: 0, standInsCreated: 0, soldiersImport: 1, soldiersSkipped: 1, soldiersUnmatched: 1, units: 2 },
};
const BLOCKED: QmImportPlan = { ...PLAN, problems: [{ level: 'blocking', text: 'הטאב "פלוגה ד": אין פלוגה בשם הזה באפליקציה' }] };
const EMPTY: QmImportPlan = { ...PLAN, items: [], soldiers: [], rasaps: [], newCompanies: [], problems: [], totals: { itemsNew: 0, itemsExisting: 0, itemsReordered: 0, companiesCreated: 0, soldiersCreated: 0, standInsCreated: 0, soldiersImport: 0, soldiersSkipped: 0, soldiersUnmatched: 0, units: 0 } };

function show(extra: Parameters<typeof respond>[0] = {}): void {
  respond({
    '/api/companies': { status: 200, body: [{ id: 'c1', code: 'A', name: 'פלוגה א', sortOrder: 1, isActive: true }] },
    'POST /api/quartermaster/import': { status: 201, body: { plan: PLAN } },
    ...extra,
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter>
          <QuartermasterImportPage />
        </MemoryRouter>
      </ToastProvider>
    </Provider>,
  );
}

// The mock reads the request body as JSON, so the stand-in "workbook" is a tiny JSON text under an .xlsx name.
const xlsx = (name = 'לוגיסטיקה.xlsx', size?: number): File => {
  const f = new File(['{}'], name);
  if (size !== undefined) Object.defineProperty(f, 'size', { value: size });
  return f;
};
const pick = (file: File): void => {
  fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
};
const check = (): HTMLButtonElement => screen.getByRole('button', { name: t.check }) as HTMLButtonElement;

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('choosing the file', () => {
  it('explains what the import does and offers nothing until a file is chosen', () => {
    show();
    expect(screen.getByText(t.how[0] ?? '')).toBeTruthy();
    expect(check().disabled).toBe(true);
    pick(xlsx());
    expect(screen.getByText(t.chosen('לוגיסטיקה.xlsx'))).toBeTruthy();
    expect(check().disabled).toBe(false);
  });

  it('refuses a file that is not an xlsx, and one that is too large', () => {
    show();
    pick(xlsx('notes.txt'));
    expect(screen.getByText(t.onlyXlsx)).toBeTruthy();
    expect(check().disabled).toBe(true);
    pick(xlsx('big.xlsx', 9 * 1024 * 1024));
    expect(screen.getByText(t.tooBig)).toBeTruthy();
    expect(check().disabled).toBe(true);
  });
});

describe('the preview', () => {
  it('shows the figures, the notes, the רס"פים and the soldiers with what will happen to each', async () => {
    show();
    pick(xlsx());
    fireEvent.click(check());
    expect(await screen.findByText(PLAN.problems[0]?.text ?? '')).toBeTruthy();
    expect(screen.getByText(t.figures.itemsNew)).toBeTruthy();
    expect(screen.getByText('אלון חגי', { exact: false })).toBeTruthy();
    expect(screen.getByText(t.rasapSet)).toBeTruthy();
    expect(screen.getByText(t.status.unmatched)).toBeTruthy();
    expect(screen.getAllByText(t.status['has-equipment']).length).toBeGreaterThan(0);
    expect(screen.getByText(t.item.existing)).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.path).toBe('/api/quartermaster/import');
  });

  it('saves nothing by itself: it asks the server only for a preview', async () => {
    show();
    pick(xlsx());
    fireEvent.click(check());
    await screen.findByText(t.problemsTitle);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('will not offer the import while something blocks it, and says so', async () => {
    show({ 'POST /api/quartermaster/import': { status: 201, body: { plan: BLOCKED } } });
    pick(xlsx());
    fireEvent.click(check());
    expect(await screen.findByText(t.blockedNote)).toBeTruthy();
    expect((screen.getByRole('button', { name: t.import }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('will not offer the import when there is nothing to import', async () => {
    show({ 'POST /api/quartermaster/import': { status: 201, body: { plan: EMPTY } } });
    pick(xlsx());
    fireEvent.click(check());
    expect(await screen.findByText(t.nothingNote)).toBeTruthy();
    expect((screen.getByRole('button', { name: t.import }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers the import when the only thing to do is move existing items to the file’s order', async () => {
    const reorderOnly: QmImportPlan = { ...EMPTY, items: [{ name: 'ווסט', stock: 5, isNew: false, showInGrid: true }], totals: { ...EMPTY.totals, itemsExisting: 1, itemsReordered: 1 } };
    show({ 'POST /api/quartermaster/import': { status: 201, body: { plan: reorderOnly } } });
    pick(xlsx());
    fireEvent.click(check());
    expect(await screen.findByText(t.figures.reordered)).toBeTruthy();
    expect(screen.queryByText(t.nothingNote)).toBeNull();
    expect((screen.getByRole('button', { name: t.import }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: t.import }));
    expect(within(await screen.findByRole('alertdialog')).getByText(/יסודרו מחדש לפי סדר הקובץ/)).toBeTruthy();
  });

  it('says what the server refused', async () => {
    show({ 'POST /api/quartermaster/import': { status: 400, body: { message: 'הקובץ אינו קובץ אקסל (xlsx)' } } });
    pick(xlsx());
    fireEvent.click(check());
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(screen.queryByText(t.problemsTitle)).toBeNull();
  });
});

describe('confirming', () => {
  async function toConfirm(): Promise<HTMLElement> {
    // The same path answers a preview and a commit; only the query tells them apart.
    show({
      'POST /api/quartermaster/import': ({ search }) => ({
        status: 201,
        body: search.get('commit') ? { plan: PLAN, result: { itemsCreated: 1, itemsReordered: 0, companiesCreated: 0, soldiersCreated: 0, standInsCreated: 0, forms: 1, rasapsSet: 1, units: 5 } } : { plan: PLAN },
      }),
    });
    pick(xlsx());
    fireEvent.click(check());
    await screen.findByText(t.problemsTitle);
    fireEvent.click(screen.getByRole('button', { name: t.import }));
    return screen.findByRole('alertdialog');
  }

  it('states what will be created before anything is saved, and can be called off', async () => {
    const dialog = await toConfirm();
    expect(within(dialog).getByText(t.confirmBody(1, 1, 2, 0))).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: he.common.cancel }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('imports once confirmed and shows what was created, with a way on', async () => {
    const dialog = await toConfirm();
    fireEvent.click(within(dialog).getByRole('button', { name: t.import }));
    expect(await screen.findByText(t.done, { selector: 'h2' })).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2);
    expect(screen.getByRole('link', { name: t.toGrid })).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.check })).toBeNull();
  });
});

describe('creating what the file needs and the app lacks', () => {
  const CREATING: QmImportPlan = {
    ...PLAN,
    newCompanies: [{ key: 'רפואה', name: 'רפואה' }],
    soldiers: [
      ...PLAN.soldiers,
      { company: 'new:רפואה', name: 'רס"פ רפואה', soldierId: null, create: { company: 'new:רפואה', firstName: 'רס"פ', lastName: 'רפואה', kind: 'standIn' }, status: 'import', lines: [{ item: 'צר"פ', quantity: 40, note: null }] },
      { company: 'A', name: 'שלמה אברמס', soldierId: null, create: { company: 'A', firstName: 'שלמה', lastName: 'אברמס', personalNumber: '8501006', phone: '052-1', kind: 'soldier' }, status: 'import', lines: [{ item: 'ווסט לוחם', quantity: 2, note: null }] },
      { company: 'A', name: 'סלאח (רס"פ זמני)', soldierId: null, create: { company: 'A', firstName: 'סלאח', lastName: '(רס"פ זמני)', kind: 'standIn' }, status: 'import', lines: [{ item: 'שולחן', quantity: 3, note: null }] },
    ],
    totals: { ...PLAN.totals, companiesCreated: 1, soldiersCreated: 3, standInsCreated: 2, units: 47 },
  };
  const asked: URLSearchParams[] = [];
  const showCreating = (): void => {
    asked.length = 0;
    show({
      'POST /api/quartermaster/import': ({ search }) => {
        asked.push(search);
        return { status: 201, body: search.get('commit') ? { plan: CREATING, result: { itemsCreated: 1, itemsReordered: 0, companiesCreated: 1, soldiersCreated: 3, standInsCreated: 2, forms: 4, rasapsSet: 2, units: 47 } } : { plan: CREATING } };
      },
    });
  };

  it('is on by default, and says what it does before anything is checked', () => {
    show();
    const box = screen.getByLabelText(t.createMissing) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(screen.getByText(t.createMissingHint)).toBeTruthy();
  });

  it('asks the server for it in the preview and says exactly what would be created', async () => {
    showCreating();
    pick(xlsx());
    fireEvent.click(check());
    expect(await screen.findByText(t.createsTitle)).toBeTruthy();
    expect(asked[0]?.get('createMissing')).toBe('true');
    expect(screen.getAllByText('רפואה').length).toBeGreaterThan(0);
    expect(screen.getAllByText('סלאח (רס"פ זמני)').length).toBeGreaterThan(0);
    expect(screen.getByText(t.figures.newCompanies)).toBeTruthy();
    expect(screen.getByText(t.figures.standIns)).toBeTruthy();
    expect(screen.getByText(t.figures.newSoldiers)).toBeTruthy();
    expect(screen.getAllByText('שלמה אברמס').length).toBeGreaterThan(0);
    expect(screen.getByText(t.createsSoldier)).toBeTruthy();
    expect(asked[0]?.get('createSoldiers')).toBe('true');
  });

  it('asks for it again in the commit, so what is created is what was shown, and the confirmation names it', async () => {
    showCreating();
    pick(xlsx());
    fireEvent.click(check());
    await screen.findByText(t.createsTitle);
    fireEvent.click(screen.getByRole('button', { name: t.import }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/1 פלוגות חדשות/)).toBeTruthy();
    expect(within(dialog).getByText(/2 רס"פים זמניים/)).toBeTruthy();
    expect(within(dialog).getByText(/1 חיילים מהקובץ/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: t.import }));
    await waitFor(() => expect(asked.some((q) => q.get('commit') === 'true' && q.get('createMissing') === 'true')).toBe(true));
  });

  it('has the soldiers option on by default too, and sends it off when switched off, dropping what was shown', async () => {
    showCreating();
    pick(xlsx());
    expect((screen.getByLabelText(t.createSoldiers) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(check());
    await screen.findByText(t.createsTitle);
    fireEvent.click(screen.getByLabelText(t.createSoldiers));
    expect(screen.queryByText(t.createsTitle)).toBeNull();
    fireEvent.click(check());
    await waitFor(() => expect(asked.some((q) => q.get('createSoldiers') === 'false' && q.get('createMissing') === 'true')).toBe(true));
  });

  it('can be switched off, which asks for the preview without it and drops what was shown', async () => {
    showCreating();
    pick(xlsx());
    fireEvent.click(check());
    await screen.findByText(t.createsTitle);
    fireEvent.click(screen.getByLabelText(t.createMissing));
    expect(screen.queryByText(t.createsTitle)).toBeNull();
    fireEvent.click(check());
    await waitFor(() => expect(asked.some((q) => q.get('createMissing') === 'false')).toBe(true));
  });

  it('shows no such section when nothing needs creating', async () => {
    show();
    pick(xlsx());
    fireEvent.click(check());
    await screen.findByText(t.problemsTitle);
    expect(screen.queryByText(t.createsTitle)).toBeNull();
  });
});

describe('starting over', () => {
  const COUNTS = { items: 12, forms: 40, movements: 90, counts: 2, holdings: 35, rasaps: 3 };
  const open = async (extra: Parameters<typeof respond>[0] = {}): Promise<void> => {
    show({ '/api/quartermaster/reset': ({ method }) => (method === 'GET' ? { status: 200, body: COUNTS } : { status: 201, body: { items: 12 } }), ...extra });
    // The button stays off until the counts are in, so a click before that would do nothing.
    await screen.findByText(`${t.startOver.counts.forms} 40`);
    fireEvent.click(screen.getByRole('button', { name: t.startOver.action }));
  };

  it('shows exactly what would be erased, before anything is asked', async () => {
    show({ '/api/quartermaster/reset': { status: 200, body: COUNTS } });
    expect(await screen.findByText(`${t.startOver.counts.forms} 40`)).toBeTruthy();
    expect(screen.getByText(`${t.startOver.counts.items} 12`)).toBeTruthy();
    expect((screen.getByRole('button', { name: t.startOver.action }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says so, and offers nothing to erase, when there is nothing', async () => {
    show({ '/api/quartermaster/reset': { status: 200, body: { items: 0, forms: 0, movements: 0, counts: 0, holdings: 0, rasaps: 0 } } });
    expect(await screen.findByText(t.startOver.empty)).toBeTruthy();
    expect((screen.getByRole('button', { name: t.startOver.action }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('asks for the word to be typed, and keeps the button off until it is exactly right', async () => {
    await open();
    const dialog = await screen.findByRole('alertdialog');
    const go = within(dialog).getByRole('button', { name: t.startOver.confirmAction }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    const field = within(dialog).getByLabelText(new RegExp(t.startOver.phrase));
    fireEvent.change(field, { target: { value: 'מחק' } });
    expect(go.disabled).toBe(true);
    fireEvent.change(field, { target: { value: t.startOver.phrase } });
    expect(go.disabled).toBe(false);
    expect(within(dialog).getByText(t.startOver.confirmBody)).toBeTruthy();
  });

  it('can be called off without erasing anything', async () => {
    await open();
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: he.common.cancel }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('erases once confirmed, sends the typed word, and leaves the page ready for a new file', async () => {
    await open();
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText(new RegExp(t.startOver.phrase)), { target: { value: t.startOver.phrase } });
    fireEvent.click(within(dialog).getByRole('button', { name: t.startOver.confirmAction }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ confirm: t.startOver.phrase });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('button', { name: t.check })).toBeTruthy();
  });

  it('says what the server refused and keeps the dialog open', async () => {
    await open({ 'POST /api/quartermaster/reset': { status: 400, body: { message: 'כדי לאפס יש להקליד: מחק הכל' } } });
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText(new RegExp(t.startOver.phrase)), { target: { value: t.startOver.phrase } });
    fireEvent.click(within(dialog).getByRole('button', { name: t.startOver.confirmAction }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });
});
