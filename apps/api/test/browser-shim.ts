// The small part of a browser that the website's offline code (apps/web/lib) needs, so it can be tested against the real API:
// storage that outlives "closing the app", a connection that can be cut, and the service worker's kept answers
// (apps/web/public/sw.js does the same with GET /api/... on a real phone).

type Rows = Map<unknown, Record<string, unknown>>;
interface Store { keyPath: string; auto: boolean; next: number; rows: Rows }
type Req = { result?: unknown; error?: unknown; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void };

/** IndexedDB with what the app uses of it: one transaction at a time, finished when nothing in it is left to do. */
function fakeIndexedDB(dbs: Map<string, Map<string, Store>>) {
  let last: Promise<void> = Promise.resolve();
  return {
    open(name: string) {
      const req: Req = {};
      setTimeout(() => {
        const isNew = !dbs.has(name);
        const stores = dbs.get(name) ?? new Map<string, Store>();
        dbs.set(name, stores);
        req.result = {
          close() {},
          createObjectStore(s: string, o: { keyPath: string; autoIncrement?: boolean }) {
            stores.set(s, { keyPath: o.keyPath, auto: !!o.autoIncrement, next: 1, rows: new Map() });
          },
          transaction(s: string) {
            const store = stores.get(s)!;
            const todo: (() => void)[] = [];
            const tx: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; error: unknown; objectStore: () => unknown } = { error: null, objectStore: () => api };
            const ask = (work: () => unknown) => {
              const r: Req = {};
              todo.push(() => { r.result = work(); r.onsuccess?.(); });
              return r;
            };
            const put = (value: Record<string, unknown>) => ask(() => {
              const row = structuredClone(value);
              if (store.auto && row[store.keyPath] === undefined) row[store.keyPath] = store.next;
              const key = row[store.keyPath];
              if (typeof key === 'number') store.next = Math.max(store.next, key + 1);
              store.rows.set(key, row);
              return key;
            });
            const api = {
              put, add: put,
              get: (k: unknown) => ask(() => structuredClone(store.rows.get(k))),
              getAll: () => ask(() => [...store.rows.values()].sort((a, b) => Number(a[store.keyPath]) - Number(b[store.keyPath])).map((x) => structuredClone(x))),
              delete: (k: unknown) => ask(() => void store.rows.delete(k)),
              clear: () => ask(() => store.rows.clear()),
            };
            last = last.then(async () => {
              await null;
              while (todo.length) todo.shift()!();
              tx.oncomplete?.();
            });
            return tx;
          },
        };
        if (isNew) req.onupgradeneeded?.();
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
}

function fakeCaches() {
  const all = new Map<string, Map<string, Response>>();
  return {
    open: async (name: string) => {
      const c = all.get(name) ?? new Map<string, Response>();
      all.set(name, c);
      return {
        match: async (k: string) => c.get(k)?.clone(),
        put: async (k: string, r: Response) => { c.delete(k); c.set(k, r); },
        delete: async (k: string) => c.delete(k),
        keys: async () => [...c.keys()].map((url) => ({ url })),
      };
    },
    keys: async () => [...all.keys()],
    delete: async (name: string) => all.delete(name),
  };
}

function fakeLocalStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k) };
}

/** What happens to a request: it goes through, there is no connection, or an answer of the test's own. */
type Net = (method: string, path: string) => 'through' | 'cut' | 'lose the answer' | number;

export function fakeBrowser() {
  const events = new EventTarget();
  const real = globalThis.fetch;
  const caches = fakeCaches();
  const sent: string[] = [];
  const broken: string[] = [];
  const net: { on: boolean; rule: Net } = { on: true, rule: () => 'through' };
  const dbs = new Map<string, Map<string, Store>>();
  const fetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const u = new URL(url);
    const headers = new Headers(init.headers);
    const cache = await caches.open('zanora-data-v1');
    const key = new URL(url);
    key.searchParams.set('__uni', headers.get('x-university-id') ?? '');
    const saved = async () => {
      const r = method === 'GET' ? await cache.match(key.href) : undefined;
      if (!r) throw new TypeError('Failed to fetch');
      const marked = new Headers(r.headers);
      marked.set('x-zanora-saved', '1');
      return new Response(await r.text(), { status: 200, headers: marked });
    };
    const how = net.on ? net.rule(method, u.pathname + u.search) : 'cut';
    if (how === 'cut') return saved();
    if (typeof how === 'number') return new Response(JSON.stringify({ message: 'Test' }), { status: how, headers: { 'content-type': 'application/json' } });
    if (method !== 'GET') sent.push(`${method} ${u.pathname}`);
    const r = await real(url, { ...init, headers });
    if (r.status >= 500) broken.push(`${r.status} ${method} ${u.pathname}${u.search}`);
    // Everyone here is signed in: being told otherwise is a fault too, and the answer says why.
    if (r.status === 401) broken.push(`401 ${method} ${u.pathname}: ${await r.clone().text()}`);
    if (how === 'lose the answer') throw new TypeError('Failed to fetch');
    if (method === 'GET' && r.status === 200) await cache.put(key.href, r.clone());
    return r;
  };
  const values: Record<string, unknown> = {
    localStorage: fakeLocalStorage(), indexedDB: fakeIndexedDB(dbs), caches, fetch, BroadcastChannel: undefined,
    navigator: { get onLine() { return net.on; } },
    window: {
      location: { origin: 'http://web.test' },
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: number) => clearTimeout(id),
      addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    },
  };
  const before = Object.fromEntries(Object.keys(values).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(values)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  return {
    sent,
    /** Requests the server itself failed on, or refused as signed out. There should be none, also where the app would try again and hide it. */
    broken,
    /** What a store of the app's IndexedDB holds. */
    rows: (db: string, store: string) => [...(dbs.get(db)?.get(store)?.rows.values() ?? [])],
    on: (event: string, fn: () => void) => events.addEventListener(event, fn),
    /** Cuts the connection, or brings it back. */
    connect(on: boolean) {
      net.on = on;
      events.dispatchEvent(new Event(on ? 'online' : 'offline'));
    },
    /** Decides about each request while connected; without a rule all go through. */
    rule(rule: Net = () => 'through') { net.rule = rule; },
    restore() {
      for (const [k, d] of Object.entries(before)) {
        if (d) Object.defineProperty(globalThis, k, d);
        else delete (globalThis as Record<string, unknown>)[k];
      }
    },
  };
}
