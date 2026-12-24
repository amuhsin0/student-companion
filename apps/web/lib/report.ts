// Tells the server when a screen crashes, so whoever runs ZANORA gets an email about it (apps/api/src/alerts). Sends what
// broke and on which page: never who it was, and the server takes out anything that looks like what someone wrote.
import { API_URL, isOffline, isOfflineError } from './network';

/** Reports one page load may send: a crash that repeats is one problem. */
const MAX = 5;
const sent = new Set<string>();

/**
 * Not faults in ZANORA: a lost connection, a page from before an update asking for files that are gone, a permission the
 * person refused, a recording stopped before it began, and what browser extensions do.
 */
const NOT_OURS =
  /ResizeObserver loop|^Script error\.?$|Loading (?:CSS )?chunk|dynamically imported module|Importing a module script failed|Failed to fetch|^Load failed|NetworkError|network connection was lost|play\(\) request was interrupted/i;
const EXTENSION = /(?:chrome|moz|safari|safari-web)-extension:/;

export function reportProblem(error: unknown, path?: string) {
  if (typeof window === 'undefined') return;
  const e = (typeof error === 'object' && error !== null ? error : { message: String(error) }) as { name?: string; message?: string; stack?: string; digest?: string; status?: number };
  const name = String(e.name ?? 'Error');
  // A digest is all a browser is told about a page that failed on the website's server.
  const message = String(e.message ?? '') + (e.digest ? ` (digest ${e.digest})` : '');
  // An error with a status is the API's answer: the server notes its own faults.
  if (isOfflineError(error) || isOffline() || e.status !== undefined || name === 'AbortError' || name === 'NotAllowedError' || name === 'ChunkLoadError') return;
  if (NOT_OURS.test(message) || EXTENSION.test(e.stack ?? '')) return;
  const key = `${name}|${message}`;
  if (sent.has(key) || sent.size >= MAX) return;
  sent.add(key);
  const body = { name: name.slice(0, 200), message: message.slice(0, 4000), stack: e.stack?.slice(0, 20_000), path: (path ?? window.location.pathname).slice(0, 500) };
  // keepalive: it still goes out when the person closes the page at once.
  void fetch(`${API_URL}/problems`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => {});
}
