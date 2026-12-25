// Changing the language, in the browser: remember it on this device, save it on the account (so reminders and other
// devices follow), then reload so every screen is drawn again in it, right to left where the language needs.
import { api, signedIn } from '../auth';
import { dropPages } from '../worker';
import { isLang, LANG_COOKIE, type Lang } from './config';

/** The language chosen on this device, if any. */
export function chosenLang(): Lang | null {
  const v = document.cookie.split('; ').find((c) => c.startsWith(`${LANG_COOKIE}=`))?.slice(LANG_COOKIE.length + 1);
  return isLang(v) ? v : null;
}

export function rememberLang(lang: Lang) {
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
}

/** Saves the language on the account. Failing is fine: the next visit tries again. */
export function saveLangOnAccount(lang: Lang) {
  return api('/me', { method: 'PATCH', body: JSON.stringify({ locale: lang }) }).catch(() => {});
}

export async function chooseLang(lang: Lang) {
  rememberLang(lang);
  if (signedIn()) await saveLangOnAccount(lang);
  await dropPages();
  window.location.reload();
}
