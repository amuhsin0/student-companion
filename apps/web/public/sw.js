// Shows a friendly page when the phone is offline, instead of the browser's error, and shows push notifications. Nothing else is cached:
// the app's data always comes fresh from the server.
const CACHE = 'companion-offline-v3';
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});

// Push notifications from the API (see lib/push.ts). The payload is { id, title, body, link, tag }. Study reminders share the
// tag 'study', so a newer one takes the place of one still showing; every other notification stands on its own.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : '' };
  }
  const link = typeof data.link === 'string' && data.link.startsWith('/') && !data.link.startsWith('//') ? data.link : '/notifications';
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : data.id || undefined;
  event.waitUntil(
    self.registration.showNotification(data.title || 'ZANORA', {
      body: data.body || '',
      icon: '/icon-192.png',
      // The phone's status bar draws only a shape, in one colour: this is the mark as a white shape.
      badge: '/badge.png',
      tag,
      // A replacement still buzzes, as an app's reminder does.
      renotify: !!tag,
      vibrate: [80, 40, 80],
      timestamp: Date.now(),
      data: { link },
    }),
  );
});

// Tapping one opens its page, in the app's window if one is open.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.link || '/notifications', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.navigate(url).then((w) => (w || open).focus());
      return self.clients.openWindow(url);
    }),
  );
});
