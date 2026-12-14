// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { store } from '../../app/store';
import { ToastProvider } from '../../components/toast';
import { he } from '../../i18n/he';
import type { NotificationItem, NotificationsList } from '../../lib/types';
import { calls, resetApi, respond } from '../../test/mockApi';
import { NotificationBell } from './NotificationBell';
import { EnablePushBanner } from './EnablePushBanner';

const t = he.notifications.bell;
const now = new Date().toISOString();
const item = (over: Partial<NotificationItem>): NotificationItem => ({
  id: crypto.randomUUID(),
  type: 'MESAKEM_NOT_FINISHED',
  title: 'המסכם של היום עוד לא נסגר',
  body: 'עד 19:00',
  url: '/target',
  createdAt: now,
  readAt: null,
  resolvedAt: null,
  ...over,
});

beforeEach(resetApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function show(list: NotificationsList, ui = <NotificationBell />): void {
  respond({
    '/api/notifications': { status: 200, body: list },
    'POST /api/notifications/read-all': { status: 204, body: undefined },
    '/api/push': { status: 200, body: { publicKey: 'BKey', devices: 0 } },
  });
  render(
    <Provider store={store}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={ui} />
            <Route path="/target" element={<p>target screen</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </Provider>,
  );
}

describe('NotificationBell', () => {
  it('shows the unread count, and a deadline met late as טופל', async () => {
    const late = item({ title: 'ספירת הערב עוד לא נסגרה', resolvedAt: now, readAt: now });
    show({ items: [item({}), late], unread: 1 });
    const bell = await screen.findByRole('button', { name: t.open(1) });
    fireEvent.click(bell);
    const panel = screen.getByRole('dialog', { name: t.title });
    expect(within(panel).getByText(late.title).closest('button')?.textContent).toContain(t.resolved);
  });

  it('opens a notification: marks it read and goes to its screen', async () => {
    const n = item({});
    show({ items: [n], unread: 1 });
    fireEvent.click(await screen.findByRole('button', { name: t.open(1) }));
    fireEvent.click(screen.getByText(n.title));
    expect(await screen.findByText('target screen')).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === `/api/notifications/${n.id}/read`)).toBe(true));
  });

  it('marks everything read at once', async () => {
    show({ items: [item({}), item({})], unread: 2 });
    fireEvent.click(await screen.findByRole('button', { name: t.open(2) }));
    fireEvent.click(screen.getByRole('button', { name: t.readAll }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/notifications/read-all')).toBe(true));
  });

  it('says there is nothing when there is nothing', async () => {
    show({ items: [], unread: 0 });
    fireEvent.click(await screen.findByRole('button', { name: t.open(0) }));
    expect(screen.getByText(t.empty)).toBeTruthy();
  });
});

describe('EnablePushBanner', () => {
  const iphone = (): void => {
    vi.stubGlobal('navigator', { ...navigator, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 });
  };

  it('tells an iPhone in Safari how to install, and stays away for 30 days once waved off', async () => {
    iphone();
    show({ items: [], unread: 0 }, <EnablePushBanner />);
    expect(await screen.findByText(he.notifications.banner.install)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: he.notifications.banner.dismiss }));
    expect(screen.queryByText(he.notifications.banner.install)).toBeNull();
    expect(Number(localStorage.getItem('pushBannerDismissedAt'))).toBeGreaterThan(0);
  });

  it('says nothing on a browser that cannot receive push at all', async () => {
    show({ items: [], unread: 0 }, <EnablePushBanner />);
    await waitFor(() => expect(calls.some((c) => c.path === '/api/push')).toBe(true));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
