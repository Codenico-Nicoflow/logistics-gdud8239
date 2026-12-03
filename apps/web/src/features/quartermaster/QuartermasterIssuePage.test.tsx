// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { QmForm, QmItem, QmSoldierState, SoldierSummary } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { QuartermasterIssuePage } from './QuartermasterIssuePage';

// A real canvas does not exist in jsdom; the pad's whole job here is to hand over a drawing.
vi.mock('../../components/SignaturePad', () => ({
  SignaturePad: ({ onChange }: { onChange: (v: string | null) => void }) => (
    <button type="button" onClick={() => onChange('data:image/png;base64,AAAA')}>
      חתימה
    </button>
  ),
}));

const t = he.quartermaster;

const soldier: SoldierSummary = {
  id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1234567', phone: null, receiptNo: '4421', company: 'A',
  isActive: true, isAttached: false, openSignatureCount: 0, isEnlisted: true,
};
const item = (id: string, name: string, over: Partial<QmItem> = {}): QmItem => ({
  id, name, unitOfMeasure: "יח'", showInGrid: true, stockQty: 10, isActive: true, heldQty: 0, availableQty: 10, ...over,
});
const ITEMS = [item('vest', 'ווסט לוחם', { heldQty: 2, availableQty: 3 }), item('helmet', 'קסדה ב׳'), item('table', 'שולחן', { availableQty: 0, stockQty: 1, heldQty: 1 })];

const state = (over: Partial<QmSoldierState> = {}): QmSoldierState => ({
  soldier: { id: 's1', firstName: 'דנה', lastName: 'כהן', personalNumber: '1234567', company: 'A', isActive: true },
  suggestedReceiptNo: '4421',
  armoryOpenCount: 0,
  enlistment: 'enlisted',
  latestForm: null,
  holdings: [],
  ...over,
});
const HOLDING_VEST = { itemId: 'vest', itemName: 'ווסט לוחם', unitOfMeasure: "יח'", quantity: 2, lineNotes: null };

const signedForm: QmForm = {
  signatureImage: 'data:image/png;base64,AAAA',
  id: 'f9', formNo: 9, kind: 'ISSUE', soldierId: 's1', soldierNameSnapshot: 'דנה כהן', companySnapshot: 'A', receiptNo: '4421',
  signedAt: '2026-11-29T10:00:00.000Z', issuedByNameSnapshot: 'מנפק', notes: null,
  lines: [{ id: 'l1', itemId: 'helmet', itemNameSnapshot: 'קסדה ב׳', unitOfMeasure: "יח'", quantity: 1, lineNotes: null }],
};

const routes = (s: QmSoldierState, extra: Parameters<typeof respond>[0] = {}): Parameters<typeof respond>[0] => ({
    '/api/soldiers': { status: 200, body: { rows: [soldier], total: 1 } },
    '/api/companies': { status: 200, body: [] },
    '/api/quartermaster/soldiers/s1/state': { status: 200, body: s },
    '/api/quartermaster/items': { status: 200, body: ITEMS },
    '/api/quartermaster/forms': { status: 200, body: { rows: [], total: 0 } },
    ...extra,
});

async function openSoldier(s: QmSoldierState, extra: Parameters<typeof respond>[0] = {}): Promise<void> {
  respond({
    '/api/soldiers': { status: 200, body: { rows: [soldier], total: 1 } },
    '/api/companies': { status: 200, body: [] },
    '/api/quartermaster/soldiers/s1/state': { status: 200, body: s },
    '/api/quartermaster/items': { status: 200, body: ITEMS },
    '/api/quartermaster/forms': { status: 200, body: { rows: [], total: 0 } },
    ...extra,
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter>
          <QuartermasterIssuePage />
        </MemoryRouter>
      </ToastProvider>
    </Provider>,
  );
  fireEvent.change(screen.getByPlaceholderText(he.issue.searchSoldier), { target: { value: 'דנה' } });
  fireEvent.click(await screen.findByRole('button', { name: /דנה כהן/ }));
  await screen.findByText(t.issue.listTitle);
}

const next = (): HTMLButtonElement => screen.getByRole('button', { name: new RegExp(`${t.issue.continueSign}|${t.issue.credit}`) }) as HTMLButtonElement;
// The name also appears on the picker's button below, so look only inside the list.
const row = (name: string): HTMLElement =>
  within(screen.getByText(t.issue.listTitle).closest('section') as HTMLElement).getByText(name, { selector: 'span' }).closest('li') as HTMLElement;

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('choosing a soldier', () => {
  it('shows who he is, what he holds and any armory equipment', async () => {
    await openSoldier(state({ holdings: [HOLDING_VEST], armoryOpenCount: 3, latestForm: { id: 'f1', formNo: 4, kind: 'ISSUE', signedAt: '2026-11-01T09:00:00.000Z', receiptNo: '4421' } }));
    expect(screen.getByText(t.issue.holds(1))).toBeTruthy();
    expect(screen.getByText(t.issue.holdsArmory)).toBeTruthy();
    expect(screen.getByText(/טופס אחרון 4/)).toBeTruthy();
  });

  it('starts the list from what he holds, with nothing yet to sign', async () => {
    await openSoldier(state({ holdings: [HOLDING_VEST] }));
    expect(within(row('ווסט לוחם')).getByLabelText(t.issue.quantityOf('ווסט לוחם'))).toHaveProperty('value', '2');
    expect(next().disabled).toBe(true);
    expect(screen.getByText(t.issue.noChange)).toBeTruthy();
  });

  it('starts empty for a soldier who holds nothing, and asks for an item first', async () => {
    await openSoldier(state());
    expect(screen.getByText(t.issue.emptyList)).toBeTruthy();
    expect(next().disabled).toBe(true);
  });
});

describe('the soldier picker and מחויל', () => {
  it('counts only אפסנאות equipment on a result, never the armory\'s', async () => {
    await openSoldier(state(), { '/api/soldiers': { status: 200, body: { rows: [{ ...soldier, openSignatureCount: 5, qmKindsHeld: 2 }], total: 1 } } });
    // openSoldier has already chosen him; go back to the search to look at the result itself.
    fireEvent.click(screen.getByRole('button', { name: t.issue.changeSoldier }));
    fireEvent.change(screen.getByPlaceholderText(he.issue.searchSoldier), { target: { value: 'דנה' } });
    expect(await screen.findByText(t.issue.holdsKinds(2))).toBeTruthy();
    expect(screen.queryByText(he.issue.holdsItems(5))).toBeNull();
  });

  it('will not hand equipment to a soldier who is not מחויל, but still lets him give it back', async () => {
    await openSoldier(state({ enlistment: 'not-enlisted', holdings: [HOLDING_VEST] }));
    expect(screen.getByText(t.issue.notEnlisted)).toBeTruthy();
    expect(screen.getByText(t.issue.notEnlistedBody)).toBeTruthy();
    fireEvent.click(within(row('ווסט לוחם')).getByRole('button', { name: t.issue.more('ווסט לוחם') }));
    expect(next().disabled).toBe(true);
    fireEvent.click(within(row('ווסט לוחם')).getByRole('button', { name: t.issue.fewer('ווסט לוחם') }));
    fireEvent.click(within(row('ווסט לוחם')).getByRole('button', { name: t.issue.fewer('ווסט לוחם') }));
    expect(next().disabled).toBe(false);
  });
});

describe('editing the list', () => {
  it('changes a quantity within what is on the shelf: what he holds plus what is left', async () => {
    await openSoldier(state({ holdings: [HOLDING_VEST] }));
    const r = row('ווסט לוחם');
    expect(within(r).getByText(new RegExp(t.issue.maxHint(5)))).toBeTruthy();
    fireEvent.click(within(r).getByRole('button', { name: t.issue.more('ווסט לוחם') }));
    expect(within(r).getByLabelText(t.issue.quantityOf('ווסט לוחם'))).toHaveProperty('value', '3');
    expect(within(r).getByText(t.issue.change.more(1))).toBeTruthy();
    expect(next().disabled).toBe(false);
    expect(screen.getByText(t.issue.summary(1))).toBeTruthy();

    const input = within(r).getByLabelText(t.issue.quantityOf('ווסט לוחם'));
    // The books are only what was recorded: going past them is allowed, with a warning, and raises the stock.
    fireEvent.change(input, { target: { value: '9' } });
    expect(input).toHaveProperty('value', '9');
    expect(within(r).getByText(t.issue.overBooks(4))).toBeTruthy();
    expect(screen.getByText(t.issue.overBooksNotice)).toBeTruthy();
    expect((within(r).getByRole('button', { name: t.issue.more('ווסט לוחם') }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(input, { target: { value: '5' } });
    expect(within(r).queryByText(/מעל המצבה/)).toBeNull();
    expect(screen.queryByText(t.issue.overBooksNotice)).toBeNull();
  });

  it('adds an item from the picker, also one that is sold out in the books, but not one already on the list', async () => {
    await openSoldier(state({ holdings: [HOLDING_VEST] }));
    const picker = screen.getByText(t.issue.addTitle).closest('section') as HTMLElement;
    expect((within(picker).getByRole('button', { name: new RegExp('שולחן') }) as HTMLButtonElement).disabled).toBe(false);
    expect((within(picker).getByRole('button', { name: new RegExp('ווסט לוחם') }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(picker).getByRole('button', { name: new RegExp('קסדה') }));
    expect(within(row('קסדה ב׳')).getByText(t.issue.change.added)).toBeTruthy();
    expect(next().disabled).toBe(false);
  });

  it('takes an item off the list, and an empty list is a return', async () => {
    await openSoldier(state({ holdings: [HOLDING_VEST] }));
    fireEvent.click(within(row('ווסט לוחם')).getByRole('button', { name: t.issue.remove('ווסט לוחם') }));
    expect(screen.getByText(t.issue.emptyListReturn)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.issue.credit })).toBeTruthy();
  });

  it('empties the whole list in one step', async () => {
    await openSoldier(state({ holdings: [HOLDING_VEST] }));
    fireEvent.click(screen.getByRole('button', { name: t.issue.returnAll }));
    expect(screen.getByText(t.issue.emptyListReturn)).toBeTruthy();
  });
});

describe('signing', () => {
  async function toSign(s: QmSoldierState, extra: Parameters<typeof respond>[0] = {}): Promise<void> {
    await openSoldier(s, extra);
    fireEvent.click(within(screen.getByText(t.issue.addTitle).closest('section') as HTMLElement).getByRole('button', { name: new RegExp('קסדה') }));
    fireEvent.click(next());
    await screen.findByText(t.issue.sign.review);
  }

  it('shows what he holds now and what he will hold, and suggests the receipt number from the armory', async () => {
    await toSign(state());
    expect(screen.getByText('קסדה ב׳')).toBeTruthy();
    expect(screen.getByLabelText(new RegExp(t.issue.sign.receiptNo))).toHaveProperty('value', '4421');
    expect(screen.getByText(t.issue.sign.receiptHint)).toBeTruthy();
    expect(screen.getByText(t.issue.sign.declaration.ISSUE)).toBeTruthy();
  });

  it('cannot be saved until the soldier has signed', async () => {
    await toSign(state());
    const save = screen.getByRole('button', { name: t.issue.sign.submit }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'חתימה' }));
    expect(save.disabled).toBe(false);
  });

  it('sends the whole list with the signature and shows the signed form with a way to print it', async () => {
    await toSign(state(), { 'POST /api/quartermaster/forms': { status: 201, body: signedForm } });
    fireEvent.click(screen.getByRole('button', { name: 'חתימה' }));
    fireEvent.click(screen.getByRole('button', { name: t.issue.sign.submit }));
    expect(await screen.findByText(t.issue.done.title(9))).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      soldierId: 's1',
      signatureImage: 'data:image/png;base64,AAAA',
      receiptNo: '4421',
      lines: [{ itemId: 'helmet', quantity: 1 }],
    });
    expect(screen.getByRole('link', { name: t.issue.done.open }).getAttribute('href')).toBe('/api/quartermaster/forms/f9/print');
  });

  it('tells the server to raise the stock only when the list goes past the books', async () => {
    await toSign(state({ holdings: [HOLDING_VEST] }), { 'POST /api/quartermaster/forms': { status: 201, body: signedForm } });
    // toSign added a helmet within the books; now push the vest past them (3 on the shelf + 2 held = 5) and sign again.
    fireEvent.click(screen.getByRole('button', { name: t.issue.back }));
    fireEvent.change(within(row('ווסט לוחם')).getByLabelText(t.issue.quantityOf('ווסט לוחם')), { target: { value: '7' } });
    fireEvent.click(next());
    await screen.findByText(t.issue.sign.review);
    fireEvent.click(screen.getByRole('button', { name: 'חתימה' }));
    fireEvent.click(screen.getByRole('button', { name: t.issue.sign.submit }));
    await screen.findByText(t.issue.done.title(9));
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ raiseStock: true });
  });

  it('says what the server refused and keeps the form open', async () => {
    await toSign(state(), { 'POST /api/quartermaster/forms': { status: 409, body: { message: 'אין מספיק "קסדה ב׳" פנוי' } } });
    fireEvent.click(screen.getByRole('button', { name: 'חתימה' }));
    fireEvent.click(screen.getByRole('button', { name: t.issue.sign.submit }));
    expect((await screen.findAllByText(/אין מספיק/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(t.issue.done.title(9))).toBeNull();
  });

  it('a return is credited at once: no signature step, and nothing signed is sent', async () => {
    await openSoldier(state({ holdings: [HOLDING_VEST] }), {
      'POST /api/quartermaster/forms': { status: 201, body: { ...signedForm, kind: 'RETURN', signatureImage: null, lines: [] } },
    });
    fireEvent.click(screen.getByRole('button', { name: t.issue.returnAll }));
    fireEvent.click(screen.getByRole('button', { name: t.issue.credit }));
    expect(await screen.findByText(t.issue.done.titleCredit(9))).toBeTruthy();
    expect(screen.queryByText(t.issue.sign.review)).toBeNull();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).not.toHaveProperty('signatureImage');
    expect(post?.body).toMatchObject({ soldierId: 's1', lines: [] });
  });

  it('goes back to the list without losing it', async () => {
    await toSign(state());
    fireEvent.click(screen.getByRole('button', { name: t.issue.back }));
    expect(await screen.findByText(t.issue.listTitle)).toBeTruthy();
    expect(within(row('קסדה ב׳')).getByLabelText(t.issue.quantityOf('קסדה ב׳'))).toHaveProperty('value', '1');
  });
});

describe('another soldier', () => {
  it('starts clean after "next soldier": nothing of the last list carries over', async () => {
    await openSoldier(state(), { 'POST /api/quartermaster/forms': { status: 201, body: signedForm } });
    fireEvent.click(within(screen.getByText(t.issue.addTitle).closest('section') as HTMLElement).getByRole('button', { name: new RegExp('קסדה') }));
    fireEvent.click(next());
    await screen.findByText(t.issue.sign.review);
    fireEvent.click(screen.getByRole('button', { name: 'חתימה' }));
    fireEvent.click(screen.getByRole('button', { name: t.issue.sign.submit }));
    await screen.findByText(t.issue.done.title(9));
    fireEvent.click(screen.getByRole('button', { name: t.issue.done.another }));
    await waitFor(() => expect(screen.getByPlaceholderText(he.issue.searchSoldier)).toBeTruthy());
  });
});

describe('arriving with a soldier already chosen', () => {
  it('skips the search and opens his list, as when the grid or the רס"פים send him here', async () => {
    respond(routes(state({ holdings: [HOLDING_VEST] })));
    render(
      <Provider store={store}>
        <ToastProvider>
          <MemoryRouter initialEntries={[{ pathname: '/quartermaster', state: { qmSoldier: { id: 's1', firstName: 'דנה', lastName: 'כהן' } } }]}>
            <QuartermasterIssuePage />
          </MemoryRouter>
        </ToastProvider>
      </Provider>,
    );
    expect(await screen.findByText(t.issue.listTitle)).toBeTruthy();
    expect(screen.queryByPlaceholderText(he.issue.searchSoldier)).toBeNull();
    expect(screen.getAllByText('דנה כהן').length).toBeGreaterThan(0);
  });

  it('ignores a state that is not a soldier and shows the search', () => {
    respond(routes(state()));
    render(
      <Provider store={store}>
        <ToastProvider>
          <MemoryRouter initialEntries={[{ pathname: '/quartermaster', state: { qmSoldier: { id: 5 } } }]}>
            <QuartermasterIssuePage />
          </MemoryRouter>
        </ToastProvider>
      </Provider>,
    );
    expect(screen.getByPlaceholderText(he.issue.searchSoldier)).toBeTruthy();
  });
});
