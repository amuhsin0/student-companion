// The page's language on the server: the one chosen on this device (a cookie), else the browser's own preference.
import { cookies, headers } from 'next/headers';
import { fromAcceptLanguage, isLang, LANG_COOKIE, LANG_INFO, type Lang } from './config';
import { fill, formatDate, plural, type Plural, type Vars } from './format';
import { MESSAGES } from './messages';

export async function getLang(): Promise<Lang> {
  const chosen = (await cookies()).get(LANG_COOKIE)?.value;
  if (isLang(chosen)) return chosen;
  return fromAcceptLanguage((await headers()).get('accept-language'));
}

/** Messages and helpers for a server component or page title, in the page's language. */
export async function getI18n() {
  const lang = await getLang();
  return {
    lang,
    dir: LANG_INFO[lang].dir,
    t: MESSAGES[lang],
    fill,
    plural: (forms: Plural, n: number, vars?: Vars) => plural(lang, forms, n, vars),
    date: (v: Date | string | number, opts?: Intl.DateTimeFormatOptions) => formatDate(lang, v, opts),
  };
}

/** A page title in the page's language, for a layout's generateMetadata. */
export async function titleFor(pick: (t: (typeof MESSAGES)['en']) => string) {
  const { t } = await getI18n();
  return { title: pick(t) };
}
