// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import { store } from '../../app/store';
import { calls, resetApi, respond } from '../../test/mockApi';
import { ReturnEveryone } from './ReturnEveryone';

const t = he.documents.returnEveryone;
function reply(preview: object): void {
  respond({
    '/api/signatures/return-everyone/preview': { status: 200, body: preview },
    'POST /api/signatures/return-everyone': { status: 201, body: { signatures: 2, soldiers: 2 } },
  });
}

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(): void {
  render(
    <Provider store={store}>
      <ToastProvider>
        <ReturnEveryone />
      </ToastProvider>
    </Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: t.action }));
}

describe('זכה את כולם', () => {
  it('shows the size of it and cannot be confirmed without a reason and the typed phrase', async () => {
    reply({ signatures: 2, soldiers: 2, units: 3, skippedStored: 1, withQuartermaster: 1 });
    open();
    expect(await screen.findByText(t.stats(2, 2, 3))).toBeTruthy();
    expect(screen.getByText(t.stored(1))).toBeTruthy();
    expect(screen.getByText(t.withQm(1))).toBeTruthy();
    const go = screen.getByRole('button', { name: t.confirm }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(t.reason, { exact: false }), { target: { value: 'סוף תקופה' } });
    expect(go.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(t.type(t.phrase), { exact: false }), { target: { value: t.phrase } });
    expect(go.disabled).toBe(false);
  });

  it('sends the phrase and the reason', async () => {
    reply({ signatures: 2, soldiers: 2, units: 3, skippedStored: 0, withQuartermaster: 0 });
    open();
    await screen.findByText(t.stats(2, 2, 3));
    fireEvent.change(screen.getByLabelText(t.reason, { exact: false }), { target: { value: 'סוף תקופה' } });
    fireEvent.change(screen.getByLabelText(t.type(t.phrase), { exact: false }), { target: { value: t.phrase } });
    fireEvent.click(screen.getByRole('button', { name: t.confirm }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy());
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ confirm: t.phrase, reason: 'סוף תקופה' });
  });

  it('has nothing to confirm when nothing is open', async () => {
    reply({ signatures: 0, soldiers: 0, units: 0, skippedStored: 0, withQuartermaster: 0 });
    open();
    expect(await screen.findByText(t.nothing)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t.reason, { exact: false }), { target: { value: 'סוף תקופה' } });
    fireEvent.change(screen.getByLabelText(t.type(t.phrase), { exact: false }), { target: { value: t.phrase } });
    expect((screen.getByRole('button', { name: t.confirm }) as HTMLButtonElement).disabled).toBe(true);
  });
});
