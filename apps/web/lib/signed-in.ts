// What the public pages (the front page, privacy, terms) know about the person: whether someone is signed in on this device, and
// which screen of the app they came from. Only whether the server still knows them decides anything (components/auth-provider.tsx).

/** Where the person last signed in here is kept (lib/offline-store.ts). THEME_SCRIPT looks at it before anything is drawn. */
export const USER_KEY = 'zanora-user';
const PLACE_KEY = 'zanora-place';

/** Shows what is for someone signed in (.if-in in globals.css) in place of what is for a visitor (.if-out). */
export function markSignedIn(on: boolean) {
  if (on) document.documentElement.dataset.in = '1';
  else delete document.documentElement.dataset.in;
}

/** Remembers the screen being left for a public page, so that the way back leads there. */
export function rememberPlace() {
  try {
    sessionStorage.setItem(PLACE_KEY, window.location.pathname + window.location.search);
  } catch { /* Then the way back leads to the dashboard. */ }
}

/** The screen they left, once. */
export function takePlace(): string | null {
  try {
    const at = sessionStorage.getItem(PLACE_KEY);
    sessionStorage.removeItem(PLACE_KEY);
    return at;
  } catch {
    return null;
  }
}
