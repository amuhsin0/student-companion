// The languages ZANORA speaks. Arabic and both Kurdish dialects are written right to left, in Arabic script.
// Kurdish Badini (Behdini) is the Kurmanji spoken around Duhok; it is written here in Arabic script, as it is in Iraq.

export const LANGS = ['en', 'ar', 'ckb', 'kmr'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'en';

/** The cookie that remembers the language chosen on this device (the server reads it to draw pages in that language). */
export const LANG_COOKIE = 'zanora-lang';

export interface LangInfo {
  /** The language's name in itself, as the switcher shows it. */
  name: string;
  dir: 'ltr' | 'rtl';
  /** The page's lang attribute. */
  html: string;
}

export const LANG_INFO: Record<Lang, LangInfo> = {
  en: { name: 'English', dir: 'ltr', html: 'en' },
  ar: { name: 'العربية', dir: 'rtl', html: 'ar' },
  ckb: { name: 'کوردی سۆرانی', dir: 'rtl', html: 'ckb' },
  kmr: { name: 'کوردی بادینی', dir: 'rtl', html: 'kmr-Arab' },
};

export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

/**
 * The language to use when none has been chosen on this device: the first one the browser asks for that ZANORA speaks.
 * Kurdish in Arabic script, or Sorani by name, is Sorani; other Kurdish (Kurmanji) is Badini, the Kurmanji of Iraq.
 */
export function fromAcceptLanguage(header: string | null | undefined): Lang {
  for (const part of (header ?? '').split(',')) {
    const tag = part.split(';')[0]!.trim().toLowerCase();
    if (tag === 'en' || tag.startsWith('en-')) return 'en';
    if (tag === 'ar' || tag.startsWith('ar-')) return 'ar';
    if (tag === 'ckb' || tag.startsWith('ckb-') || tag.startsWith('ku-arab')) return 'ckb';
    if (tag === 'kmr' || tag.startsWith('kmr-') || tag === 'ku' || tag.startsWith('ku-')) return 'kmr';
  }
  return DEFAULT_LANG;
}
