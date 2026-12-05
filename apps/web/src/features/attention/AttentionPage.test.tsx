// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { AttentionList } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { AttentionPage } from './AttentionPage';

const t = he.attention;
const dana = { id: 's1', name: 'דנה כהן', company: 'A' };
const ron = { id: 's2', name: 'רון לוי', company: 'B' };

const LIST: AttentionList = {
  counts: { missingSerial: 1, stockGap: 1, needsItem: 1, serialConflict: 1, missingPersonalNumber: 1, total: 5 },
  stockGaps: [{ itemId: 'i9', itemName: 'ציין לייזר', authorized: 45, counted: 10, uncounted: 22 }],
  missingSerial: [{ signatureId: 'sig1', soldier: dana, item: { id: 'i1', name: 'M-4' }, receiptNo: '70', signedAt: '2026-11-01T09:00:00.000Z' }],
  needsItem: [{ issueId: 'iss1', soldier: ron, serial: '4133', receiptNo: null, detail: 'עמודת "סוג" ריקה, מסד 4133', rowNumber: 25 }],
  serialConflicts: [{ itemId: 'i2', itemName: 'נגב', serial: '777', claimants: [{ issueId: 'c1', soldier: dana, rowNumber: 30 }, { issueId: 'c2', soldier: ron, rowNumber: 31 }] }],
  missingPersonalNumber: [{ soldier: { id: 's3', name: 'בלי מספר', company: 'A' }, itemCount: 2 }],
};
const EMPTY: AttentionList = { counts: { missingSerial: 0, stockGap: 0, needsItem: 0, serialConflict: 0, missingPersonalNumber: 0, total: 0 }, stockGaps: [], missingSerial: [], needsItem: [], serialConflicts: [], missingPersonalNumber: [] };

function show(list: AttentionList, extra: Parameters<typeof respond>[0] = {}): void {
  respond({
    '/api/attention': { status: 200, body: list },
    '/api/items': { status: 200, body: [{ id: 'i1', name: 'M-4', category: 'WEAPON', isActive: true }] },
    '/api/companies': { status: 200, body: [{ id: 'c1', code: 'A', name: 'פלוגה א', sortOrder: 1, isActive: true }, { id: 'c2', code: 'B', name: 'פלוגה ב', sortOrder: 2, isActive: true }] },
    'POST /api/attention/serial': { status: 201, body: { ok: true } },
    'POST /api/attention/issues/iss1/assign': { status: 201, body: { ok: true } },
    'POST /api/attention/issues/iss1/dismiss': { status: 201, body: { ok: true } },
    'POST /api/attention/conflicts/resolve': { status: 201, body: { ok: true } },
    'PATCH /api/soldiers/s3': { status: 200, body: {} },
    'POST /api/attention/stock/serial': { status: 201, body: { ok: true } },
    'POST /api/attention/stock/count-registered': { status: 201, body: { counted: 22 } },
    'POST /api/attention/stock/align': { status: 201, body: { authorized: 10 } },
    ...extra,
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter>
          <AttentionPage isAdmin />
        </MemoryRouter>
      </ToastProvider>
    </Provider>,
  );
}
const body = (method: string, path: string): unknown => calls.find((c) => c.method === method && c.path === path)?.body;

beforeEach(resetApi);
afterEach(cleanup);

describe('דרוש טיפול', () => {
  it('says everything is handled when there is nothing', async () => {
    show(EMPTY);
    expect(await screen.findByText(t.empty)).toBeTruthy();
  });

  it('shows how many there are of each kind and lists every card', async () => {
    show(LIST);
    await screen.findByText(t.conflictTitle('נגב', '777', 2));
    expect(screen.getByRole('radio', { name: new RegExp(t.all) })).toBeTruthy();
    expect(screen.getByText(/נחתם \d/)).toBeTruthy();
    expect(screen.getByText(t.conflictTitle('נגב', '777', 2))).toBeTruthy();
    expect(screen.getByText('בלי מספר')).toBeTruthy();
  });

  it('narrows to one kind with its tile, and by search', async () => {
    show(LIST);
    await screen.findByText(t.conflictTitle('נגב', '777', 2));
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(t.kinds.serialConflict) }));
    expect(screen.queryByText('בלי מספר')).toBeNull();
    expect(screen.getByText(t.conflictTitle('נגב', '777', 2))).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(t.all) }));
    fireEvent.change(screen.getByPlaceholderText(t.search), { target: { value: 'בלי' } });
    await waitFor(() => expect(screen.queryByText(/נחתם \d/)).toBeNull());
    expect(screen.getByText('בלי מספר')).toBeTruthy();
  });

  it('saves a missing מסד from the card, with Enter', async () => {
    show(LIST);
    await screen.findByText(t.conflictTitle('נגב', '777', 2));
    const card = screen.getByText(/נחתם \d/).closest('li') as HTMLElement;
    fireEvent.change(within(card).getByLabelText(t.serialLabel), { target: { value: ' 1234 ' } });
    fireEvent.submit(within(card).getByRole('button', { name: t.saveSerial }).closest('form') as HTMLFormElement);
    await waitFor(() => expect(body('POST', '/api/attention/serial')).toEqual({ signatureId: 'sig1', serial: '1234' }));
  });

  it('shows the server reason under the field when a מסד is refused', async () => {
    show(LIST, { 'POST /api/attention/serial': { status: 409, body: { message: 'מסד 1234 חתום כבר על רון לוי' } } });
    await screen.findByText(t.conflictTitle('נגב', '777', 2));
    const card = screen.getByText(/נחתם \d/).closest('li') as HTMLElement;
    fireEvent.change(within(card).getByLabelText(t.serialLabel), { target: { value: '1234' } });
    fireEvent.click(within(card).getByRole('button', { name: t.saveSerial }));
    expect(await within(card).findByText('מסד 1234 חתום כבר על רון לוי')).toBeTruthy();
  });

  it('gives a row an item, or dismisses it', async () => {
    show(LIST);
    await screen.findByText(t.conflictTitle('נגב', '777', 2));
    const card = screen.getByText(/מסד 4133/).closest('li') as HTMLElement;
    expect((within(card).getByRole('button', { name: t.register }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(card).getByRole('combobox'), { target: { value: 'i1' } });
    fireEvent.click(within(card).getByRole('button', { name: t.register }));
    await waitFor(() => expect(body('POST', '/api/attention/issues/iss1/assign')).toEqual({ itemId: 'i1' }));
    const dismiss = within(card).getByRole('button', { name: t.dismiss }) as HTMLButtonElement;
    await waitFor(() => expect(dismiss.disabled).toBe(false));
    fireEvent.click(dismiss);
    await waitFor(() => expect(calls.some((c) => c.path === '/api/attention/issues/iss1/dismiss')).toBe(true));
  });

  it('settles a doubled מסד by choosing the holder, or nobody', async () => {
    show(LIST);
    await screen.findByText(t.conflictTitle('נגב', '777', 2));
    fireEvent.click(screen.getByRole('button', { name: t.holds('דנה כהן') }));
    await waitFor(() => expect(body('POST', '/api/attention/conflicts/resolve')).toEqual({ itemId: 'i2', serial: '777', soldierId: 's1' }));
    const nobody = screen.getByRole('button', { name: t.nobody }) as HTMLButtonElement;
    await waitFor(() => expect(nobody.disabled).toBe(false));
    fireEvent.click(nobody);
    await waitFor(() => expect(calls.filter((c) => c.path === '/api/attention/conflicts/resolve')).toHaveLength(2));
    expect(calls.filter((c) => c.path === '/api/attention/conflicts/resolve')[1]?.body).toEqual({ itemId: 'i2', serial: '777' });
  });

  it('saves a personal number', async () => {
    show(LIST);
    await screen.findByText('בלי מספר');
    const card = screen.getByText('בלי מספר').closest('li') as HTMLElement;
    fireEvent.change(within(card).getByLabelText(t.personalNumber), { target: { value: '8123456' } });
    fireEvent.click(within(card).getByRole('button', { name: t.savePn }));
    await waitFor(() => expect(body('PATCH', '/api/soldiers/s3')).toEqual({ personalNumber: '8123456' }));
  });

  it('closes a gap between מצבה and מסדים: add a serial, count the registered ones, or fix the number', async () => {
    show(LIST);
    const card = (await screen.findByText('ציין לייזר')).closest('li') as HTMLElement;
    expect(within(card).getByText(t.stockMissing(35))).toBeTruthy();
    fireEvent.change(within(card).getByLabelText(t.serialLabel), { target: { value: 'Z-9' } });
    fireEvent.click(within(card).getByRole('button', { name: t.addStockSerial }));
    await waitFor(() => expect(body('POST', '/api/attention/stock/serial')).toEqual({ itemId: 'i9', serial: 'Z-9' }));
    const count = within(card).getByRole('button', { name: t.countRegistered(22) }) as HTMLButtonElement;
    await waitFor(() => expect(count.disabled).toBe(false));
    fireEvent.click(count);
    await waitFor(() => expect(body('POST', '/api/attention/stock/count-registered')).toEqual({ itemId: 'i9' }));
    const align = within(card).getByRole('button', { name: t.alignStock(10) }) as HTMLButtonElement;
    await waitFor(() => expect(align.disabled).toBe(false));
    fireEvent.click(align);
    await waitFor(() => expect(body('POST', '/api/attention/stock/align')).toEqual({ itemId: 'i9' }));
  });
});
