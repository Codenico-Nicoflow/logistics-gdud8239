/*
 * Service worker: push notifications only. It caches nothing and handles no fetch, so a deploy can never
 * leave an old build stuck on a phone. iOS wakes it in the background to show a push even when the app is
 * closed; every push must show a notification (iOS revokes push for an app that receives silent ones).
 * The payload is the API's PushMessage: { title, body, url?, tag? }. See docs/feat-push-spike.md.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { body: event.data ? event.data.text() : '' };
  }
  // An open app refreshes its bell now instead of at the next poll.
  const tellOpenApps = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((windows) => windows.forEach((w) => w.postMessage({ kind: 'push' })));
  event.waitUntil(
    Promise.all([tellOpenApps, self.registration.showNotification(msg.title || 'לוגיסטיקה', {
      body: msg.body || '',
      tag: msg.tag,
      dir: 'rtl',
      lang: 'he',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: msg.url || '/' },
    })]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => (w ? w.navigate(target) : undefined));
      return self.clients.openWindow(target);
    }),
  );
});
