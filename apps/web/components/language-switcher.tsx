'use client';

import { Check, Languages } from '@/components/icons';
import { useState } from 'react';
import { LANG_INFO, LANGS, type Lang } from '@/lib/i18n/config';
import { chooseLang } from '@/lib/i18n/choose';
import { useI18n } from './i18n-provider';

/**
 * A small language menu: in the sidebar, and on the public pages (light text on the home page's dark hero). `iconOnly`
 * shows just the languages icon, for a phone's top bar: tapping it opens the same list of languages.
 */
export function LanguageMenu({ onDark = false, iconOnly = false, className = '' }: { onDark?: boolean; iconOnly?: boolean; className?: string }) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  if (iconOnly) {
    return (
      <label
        title={t.language.label}
        className={`relative grid size-9 shrink-0 place-items-center rounded-xl border transition-colors ${
          onDark ? 'border-white/25 bg-white/10 text-white hover:bg-white/20' : 'border-line bg-bg-subtle text-muted hover:text-ink'
        } ${busy ? 'opacity-60' : ''} ${className}`}
      >
        <Languages size={19} aria-hidden />
        <select
          aria-label={t.language.label}
          value={lang}
          disabled={busy}
          onChange={(e) => {
            setBusy(true);
            void chooseLang(e.target.value as Lang);
          }}
          className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
        >
          {LANGS.map((l) => (
            <option key={l} value={l} lang={LANG_INFO[l].html}>
              {LANG_INFO[l].name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <label
      className={`relative flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
        onDark ? 'border-white/25 bg-white/10 text-white hover:bg-white/20' : 'border-line bg-bg-subtle text-muted hover:text-ink'
      } ${busy ? 'opacity-60' : ''} ${className}`}
    >
      <Languages size={17} aria-hidden className="shrink-0" />
      <span className="sr-only">{t.language.label}</span>
      <select
        value={lang}
        disabled={busy}
        onChange={(e) => {
          setBusy(true);
          void chooseLang(e.target.value as Lang);
        }}
        className={`min-w-0 flex-1 cursor-pointer appearance-none bg-transparent pe-4 font-medium outline-none ${onDark ? 'text-white [&>option]:text-ink' : 'text-ink'}`}
      >
        {LANGS.map((l) => (
          <option key={l} value={l} lang={LANG_INFO[l].html}>
            {LANG_INFO[l].name}
          </option>
        ))}
      </select>
      <span aria-hidden className="pointer-events-none absolute end-3 text-3xs opacity-70">▾</span>
    </label>
  );
}

/** The language choice in Settings: one card per language, its name in itself and in the page's language. */
export function LanguageCards() {
  const { t, lang } = useI18n();
  const [picked, setPicked] = useState<Lang | null>(null);
  return (
    <div role="radiogroup" aria-label={t.language.label} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {LANGS.map((l) => {
        const on = l === lang;
        return (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={picked !== null}
            onClick={() => {
              if (on) return;
              setPicked(l);
              void chooseLang(l);
            }}
            className={`flex items-center gap-3 rounded-xl border p-3 text-start transition-colors disabled:cursor-wait ${
              on ? 'border-blue bg-blue-pale/60 ring-1 ring-blue' : 'border-line hover:border-blue/50 hover:bg-bg-subtle'
            } ${picked === l ? 'animate-pulse' : ''}`}
          >
            <span className="min-w-0 flex-1">
              <span lang={LANG_INFO[l].html} dir={LANG_INFO[l].dir} className="block font-semibold text-ink">{LANG_INFO[l].name}</span>
              <span className="block text-xs text-muted">{t.language.names[l]}</span>
            </span>
            {on && <Check size={21} aria-hidden className="shrink-0 text-blue" />}
          </button>
        );
      })}
    </div>
  );
}
