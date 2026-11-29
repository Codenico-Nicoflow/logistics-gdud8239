// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { ModuleState, PublicUser } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { UsersPage } from './UsersPage';

const MODULES: ModuleState = { companySplit: true, attendance: true, kits: true, quartermaster: false };

function person(over: Partial<PublicUser> = {}): PublicUser {
  return {
    id: 'u2', username: 'dana', displayName: 'דנה לוגיסטיקה', role: 'logistics', armoryAccess: true, quartermasterAccess: false,
    companyScope: null, isActive: true, createdAt: '2026-11-01T00:00:00.000Z', isSuperAdmin: false, mfaExempt: false, ...over,
  };
}

function show(modules: ModuleState, users: PublicUser[] = [person()]): void {
  respond({
    '/api/users': { status: 200, body: users },
    '/api/modules': { status: 200, body: { enabled: modules, canChange: false } },
    '/api/companies': { status: 200, body: [] },
    '/api/auth/mfa/overview': { status: 200, body: { enforced: false, enrolled: 0, active: 0, exempt: 0 } },
    'PATCH /api/users/u2': ({ body }) => ({ status: 200, body: { ...person(), ...(body as object) } }),
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <UsersPage currentUserId="u1" />
      </ToastProvider>
    </Provider>,
  );
}

async function openEdit(): Promise<void> {
  await screen.findAllByText('דנה לוגיסטיקה');
  fireEvent.click(screen.getAllByRole('button', { name: he.users.edit })[0] as HTMLElement);
}

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('who works in which logistics world', () => {
  it('offers only the armory while the battalion has אפסנאות off', async () => {
    show(MODULES);
    await openEdit();
    expect(await screen.findByLabelText(he.users.access.armory)).toBeTruthy();
    expect(screen.queryByLabelText(he.users.access.quartermaster)).toBeNull();
  });

  it('offers both once אפסנאות is on, and saves what was ticked', async () => {
    show({ ...MODULES, quartermaster: true });
    await openEdit();
    fireEvent.click(await screen.findByLabelText(he.users.access.quartermaster));
    fireEvent.click(screen.getByRole('button', { name: he.common.save }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ armoryAccess: true, quartermasterAccess: true });
  });

  it('will not save a logistics account with no world ticked', async () => {
    show({ ...MODULES, quartermaster: true });
    await openEdit();
    fireEvent.click(await screen.findByLabelText(he.users.access.armory));
    expect(screen.getByText(he.users.access.atLeastOne)).toBeTruthy();
    expect((screen.getByRole('button', { name: he.common.save }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not ask for it on a role it does not apply to', async () => {
    show(MODULES, [person({ role: 'viewer' })]);
    await openEdit();
    await screen.findByText(he.users.editTitle('דנה לוגיסטיקה'));
    expect(screen.queryByLabelText(he.users.access.armory)).toBeNull();
  });
});
