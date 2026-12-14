// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { PushStatus } from '../../lib/types';
import { resetApi, respond } from '../../test/mockApi';
import { NotificationsPage } from './NotificationsPage';

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(status: PushStatus): void {
  respond({ '/api/push': { status: 200, body: status } });
  render(
    <Provider store={store}>
      <ToastProvider>
        <NotificationsPage isAdmin />
      </ToastProvider>
    </Provider>,
  );
}

describe('NotificationsPage', () => {
  it('tells an iPhone in a Safari tab to add the app to the home screen first', async () => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 });
    show({ publicKey: 'BKey', devices: 0 });
    expect(await screen.findByText(he.notifications.about.needsInstall)).toBeTruthy();
    expect(screen.queryByRole('button', { name: he.notifications.enable })).toBeNull();
  });

  it('says so when the server has no VAPID keys, and offers no test send', async () => {
    show({ publicKey: null, devices: 0 });
    expect(await screen.findByText(he.notifications.serverOff)).toBeTruthy();
    expect((screen.getByRole('button', { name: he.notifications.test }) as HTMLButtonElement).disabled).toBe(true);
  });
});
