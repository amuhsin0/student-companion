// ZANORA's service worker: the app opens and reads without the internet, and push notifications show.
//
// What it keeps on the device, in caches of its own:
// - zanora-shell: the pages (by address, without the query) and the offline page. The app's own screens open from the kept
//   copy at once, which is then brought up to date for the next time. Other pages are fetched fresh when online; the kept copy
//   is used offline, or when the server takes more than 6 seconds to answer.
// - zanora-static: the app's code and fonts (/_next/static/, whose names change with every version, so a kept copy never
//   goes stale). Kept once fetched; the oldest go past 800 files.
// - zanora-data: the server's answers to reading requests (GET /api/...), for each university, so the app shows what it
//   last loaded. Fetched fresh when online; the kept copy is used offline, after 8 seconds without an answer, or when the
//   server fails, and is marked with the x-zanora-saved header so the app knows. Sign-ins, file contents, exports and the
//   AI tutor are never kept. The oldest go past 2000 answers.
// The app clears zanora-data, and the files it keeps itself (zanora-files), when the person signs out (lib/offline-store.ts).
// It also asks, after each new version and once a day, for its main pages and their code to be kept ("warm").
const SHELL = 'zanora-shell-v2';
const STATIC = 'zanora-static-v1';
const DATA = 'zanora-data-v1';
// zanora-sounds: ringtones picked from the device, which the page keeps itself (lib/sounds.ts).
const KEEP = [SHELL, STATIC, DATA, 'zanora-files', 'zanora-sounds-v1'];
const OFFLINE = '/offline.html';
// Fetched again whenever this file changes, so raise the number when one of them does. The kept pages stay.
const FIRST = { version: 4, files: [OFFLINE, '/icon-192.png', '/badge.png'] };
const SAVED_HEADER = 'x-zanora-saved';
// Requests whose answers are never kept: signing in, file contents, downloads and exports, the AI tutor, live streams.
const NOT_KEPT = [/^\/api\/auth\//, /^\/api\/push\//, /\/parts\//, /\/file$/, /\/export/, /\/tutor/, /\/health$/, /\/events/, /\/stream/];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL)
      .then((cache) => cache.addAll(FIRST.files.map((file) => new Request(file, { cache: 'reload' }))))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** A promise that fails after ms milliseconds without an answer. */
function within(promise, ms) {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('timeout')), ms);
    promise.then((r) => { clearTimeout(timer); done(r); }, (e) => { clearTimeout(timer); fail(e); });
  });
}
const typeOf = (r) => r.headers.get('content-type') || '';
async function trim(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}
/** A kept answer, marked as such for the app. */
async function marked(saved) {
  const headers = new Headers(saved.headers);
  headers.set(SAVED_HEADER, '1');
  return new Response(await saved.blob(), { status: saved.status, statusText: saved.statusText, headers });
}

/**
 * A copy of the answer, taken before the page reads it (a body can be read only once). Registered first, so it runs
 * before anything hands the answer on.
 */
const copyOf = (fresh) => fresh.then((r) => r.clone());

/** The app's own screens. The page of one holds nothing of the person's: the app asks for that itself. */
const SCREENS = ['/dashboard', '/planner', '/courses', '/library', '/progress', '/notifications', '/settings'];
/** The code a page loads. */
const codeOf = (html) => [...new Set(html.match(/\/_next\/static\/[^"'\\\s)<>]+/g) || [])];
/** Which version of the app a page is, and in which language. */
const editionOf = (html) => (html.match(/<html[^>]*\blang="[^"]*"/) || [''])[0] + codeOf(html).sort().join();

/** One of the app's screens: the kept one at once. The newest is kept meanwhile, with its code, and after an update the others too. */
function screen(event, key, path) {
  const fresh = fetch(event.request);
  const copy = copyOf(fresh);
  event.respondWith((async () => {
    const saved = await (await caches.open(SHELL)).match(key);
    if (saved) return saved;
    try {
      return await fresh;
    } catch {
      return (await caches.match(OFFLINE)) || Response.error();
    }
  })());
  event.waitUntil((async () => {
    const r = await copy;
    if (r.status !== 200 || r.redirected || !typeOf(r).includes('text/html')) return;
    const shell = await caches.open(SHELL);
    const saved = await shell.match(key);
    const html = await r.clone().text();
    const updated = saved && editionOf(await saved.text()) !== editionOf(html);
    if (updated) {
      // The code first: a page must not be kept without it.
      await keepCode(html);
      await shell.put(key, r);
      await warm(SCREENS.filter((p) => p !== path));
    } else await shell.put(key, r);
  })().catch(() => {}));
}

/** Any other page: fresh when online, else the kept copy, else the offline page. */
function page(event) {
  const url = new URL(event.request.url);
  const key = url.origin + url.pathname;
  if (SCREENS.includes(url.pathname)) return screen(event, key, url.pathname);
  const fresh = fetch(event.request);
  const copy = copyOf(fresh);
  event.waitUntil(
    copy.then(async (r) => {
      if (r.status === 200 && typeOf(r).includes('text/html')) await (await caches.open(SHELL)).put(key, r);
    }).catch(() => {}),
  );
  event.respondWith((async () => {
    const saved = await (await caches.open(SHELL)).match(key);
    try {
      const r = saved ? await within(fresh, 6000) : await fresh;
      return r.status >= 500 && saved ? saved : r;
    } catch {
      return saved || (await caches.match(OFFLINE)) || Response.error();
    }
  })());
}

/**
 * The app's background workers all start from one file, and learn what to run from what follows the # in its address. An answer
 * from the cache brings the address it was kept under, with the # of the worker that came first. A new answer has no address of
 * its own, so each worker sees the one it was started with.
 */
const unnamed = (r) => new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers });

/** The app's code: kept once fetched (its names change with every version). */
function code(event) {
  const give = event.request.destination === 'worker' ? unnamed : (r) => r;
  event.respondWith((async () => {
    const cache = await caches.open(STATIC);
    const saved = await cache.match(event.request, { ignoreVary: true });
    if (saved) return give(saved);
    const r = await fetch(event.request);
    if (r.status === 200) event.waitUntil(cache.put(event.request, r.clone()).then(() => trim(cache, 800)).catch(() => {}));
    return give(r);
  })());
}

/** A reading request to the server: fresh when online, else the answer kept for it (marked). With the same mark on it, the app asks for the kept one. */
function data(event) {
  const req = event.request;
  const url = new URL(req.url);
  // The same address answers differently in each university.
  url.searchParams.set('__uni', req.headers.get('x-university-id') || '');
  const key = url.href;
  const kept = async () => (await caches.open(DATA)).match(key, { ignoreVary: true });
  if (req.headers.get(SAVED_HEADER)) return event.respondWith(kept().then((saved) => (saved ? marked(saved) : fetch(req))));
  const fresh = fetch(req);
  const copy = copyOf(fresh);
  event.waitUntil(
    copy.then(async (r) => {
      if (r.status !== 200 || !typeOf(r).includes('application/json')) return;
      const cache = await caches.open(DATA);
      await cache.put(key, r);
      await trim(cache, 2000);
    }).catch(() => {}),
  );
  event.respondWith((async () => {
    const saved = await kept();
    if (!saved) return fresh;
    try {
      const r = await within(fresh, 8000);
      return r.status >= 500 ? marked(saved) : r;
    } catch {
      return marked(saved);
    }
  })());
}

/** Icons and other files of the site: the kept copy at once, refreshed in the background. */
function asset(event) {
  const fresh = fetch(event.request);
  const copy = copyOf(fresh);
  event.waitUntil(copy.then(async (r) => {
    if (r.status === 200) await (await caches.open(SHELL)).put(event.request, r);
  }).catch(() => {}));
  event.respondWith(caches.open(SHELL).then(async (cache) => (await cache.match(event.request, { ignoreVary: true })) || fresh));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // The app's own moves between pages fetch them in a form of their own: left alone (offline, the app then loads the page
  // itself, which is answered below).
  if (req.headers.get('RSC') || url.searchParams.has('_rsc')) return;
  if (req.mode === 'navigate') {
    if (!url.pathname.startsWith('/api/')) page(event);
    return;
  }
  if (url.pathname.startsWith('/_next/static/')) return code(event);
  if (url.pathname.startsWith('/api/')) {
    if (!NOT_KEPT.some((re) => re.test(url.pathname))) data(event);
    return;
  }
  // The sounds are asked for by the page itself, so they have no destination.
  if (url.pathname.startsWith('/sounds/') || ['image', 'font', 'manifest', 'style', 'script'].includes(req.destination)) asset(event);
});

/** Keeps the code a page loads. True when all of it is kept. */
async function keepCode(html) {
  let all = true;
  const cache = await caches.open(STATIC);
  for (const file of codeOf(html)) {
    if (await cache.match(file)) continue;
    const got = await fetch(file).catch(() => null);
    if (got && got.status === 200) await cache.put(file, got);
    else all = false;
  }
  return all;
}

/** Keeps the given pages, and the code they load, for opening at once and offline. True when all of it is kept. */
async function warm(pages) {
  let all = true;
  const shell = await caches.open(SHELL);
  for (const path of pages) {
    try {
      const url = new URL(path, self.location.origin);
      const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      if (r.status !== 200 || r.redirected || !typeOf(r).includes('text/html')) throw new Error('not the page');
      if (await keepCode(await r.clone().text())) await shell.put(url.origin + url.pathname, r);
      else all = false;
    } catch {
      // Kept next time.
      all = false;
    }
  }
  await trim(await caches.open(STATIC), 800);
  return all;
}

// From the app (lib/worker.ts): to watch a page that was loading while this worker started, and to keep the main pages.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'claim') event.waitUntil(self.clients.claim());
  const pages = event.data && event.data.type === 'warm' && Array.isArray(event.data.pages) ? event.data.pages : null;
  if (!pages) return;
  const kept = warm(pages.filter((p) => typeof p === 'string' && p.startsWith('/') && !p.startsWith('//')).slice(0, 20));
  event.waitUntil(kept.catch(() => false).then((all) => event.ports[0] && event.ports[0].postMessage(all)));
});

// Push notifications from the API (see lib/push.ts). The payload is { ids, kind, lang, title, body,
// link, tag, inApp }. Study reminders share the tag 'study', so a newer one takes the place of one still showing; every other
// notification stands on its own.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : '' };
  }
  // The person's Android app shows this one itself now. A browser on an Android phone from before that stops by itself, so
  // that nothing comes twice; other devices go on.
  if (data.inApp && /Android/i.test(navigator.userAgent)) {
    event.waitUntil(self.registration.pushManager.getSubscription().then((s) => s && s.unsubscribe()));
    return;
  }
  const link = typeof data.link === 'string' && data.link.startsWith('/') && !data.link.startsWith('//') ? data.link : '/notifications';
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : data.id || undefined;
  const ids = Array.isArray(data.ids) ? data.ids.filter((x) => typeof x === 'string') : [];
  event.waitUntil(
    self.registration.showNotification(data.title || 'ZANORA', {
      body: data.body || '',
      lang: typeof data.lang === 'string' ? data.lang : undefined,
      dir: 'auto',
      // A small picture for the kind of notification, in the app's own colours.
      icon: ['study', 'exam', 'assignment', 'course'].includes(data.kind) ? `/notify/${data.kind}.png` : '/icon-192.png',
      // The phone's status bar draws only a shape, in one colour: this is the mark as a white shape.
      badge: '/badge.png',
      tag,
      // A replacement still buzzes, as an app's reminder does.
      renotify: !!tag,
      vibrate: [80, 40, 80],
      timestamp: Date.now(),
      data: { link, ids },
    }),
  );
});

// Tapping one opens its page, in the app's window if one is open. The address says which were tapped, so that the app
// marks them read (components/app-start.tsx).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const to = new URL(event.notification.data?.link || '/notifications', self.location.origin);
  if (event.notification.data?.ids?.length) to.searchParams.set('notified', event.notification.data.ids.join(','));
  const url = to.href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.navigate(url).then((w) => (w || open).focus());
      return self.clients.openWindow(url);
    }),
  );
});
