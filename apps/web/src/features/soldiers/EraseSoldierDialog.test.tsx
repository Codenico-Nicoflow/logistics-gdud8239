// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { SoldierSummary } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { EraseSoldierDialog } from './SoldiersPage';

const SOLDIER: SoldierSummary = { id: 's1', firstName: 'דנה', lastName: 'כהן', company: 'A', personalNumber: null, phone: null, receiptNo: null, isActive: true, isAttached: false, openSignatureCount: 0, isEnlisted: null };
const COUNTS = { forms: 2, movements: 5, signatures: 3, stored: 0, qmForms: 0, qmMovements: 0 };
const t = he.soldiers.erase;

function open(): void {
  render(
    <Provider store={store}>
      <ToastProvider>
        <EraseSoldierDialog soldier={SOLDIER} onClose={() => {}} />
      </ToastProvider>
    </Provider>,
  );
}
const button = () => screen.getByRole('button', { name: t.action }) as HTMLButtonElement;

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('EraseSoldierDialog', () => {
  it('lists what goes and stays locked until the phrase is typed', async () => {
    respond({
      '/api/soldiers/s1/erase-preview': { status: 200, body: { name: 'דנה כהן', counts: COUNTS, holdsEquipment: false } },
      'POST /api/soldiers/s1/erase': { status: 201, body: COUNTS },
    });
    open();
    await screen.findByText(t.forms(2));
    expect(screen.getByText(t.movements(5))).toBeTruthy();
    expect(button().disabled).toBe(true);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: t.phrase } });
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/soldiers/s1/erase')).toBe(true));
    expect((calls.find((c) => c.method === 'POST')?.body as { confirm: string }).confirm).toBe(t.phrase);
  });

  it('will not offer the erase while he still holds equipment', async () => {
    respond({ '/api/soldiers/s1/erase-preview': { status: 200, body: { name: 'דנה כהן', counts: COUNTS, holdsEquipment: true } } });
    open();
    await screen.findByText(t.holds('דנה כהן'));
    expect(button().disabled).toBe(true);
  });
});
