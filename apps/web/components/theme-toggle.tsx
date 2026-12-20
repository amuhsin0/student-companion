'use client';

import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { ACCENTS, TEXT_SIZES, useAccent, useTextSize, useTheme, type Accent, type TextSize, type ThemeChoice } from '@/lib/theme';
import { useI18n } from './i18n-provider';

const OPTIONS: { id: ThemeChoice; key: 'light' | 'dark' | 'device'; icon: typeof Sun }[] = [
  { id: 'light', key: 'light', icon: Sun },
  { id: 'dark', key: 'dark', icon: Moon },
  { id: 'system', key: 'device', icon: Monitor },
];

/** Light, dark, or follow the device: a small three-way switch with a pill that slides to the choice. */
export function ThemeToggle({ wide = false }: { wide?: boolean }) {
  const { t, dir } = useI18n();
  const { choice, set } = useTheme();
  const at = OPTIONS.findIndex((o) => o.id === choice);
  return (
    <div role="radiogroup" aria-label={t.theme.label} className={`relative grid grid-cols-3 rounded-xl border border-line bg-bg-subtle p-1 ${wide ? 'max-w-sm' : ''}`}>
      <span
        aria-hidden
        className="app-indicator absolute inset-y-1 start-1 rounded-lg bg-surface-solid shadow-sm ring-1 ring-line"
        style={{ width: 'calc((100% - 0.5rem) / 3)', transform: `translateX(${at * 100 * (dir === 'rtl' ? -1 : 1)}%)` }}
      />
      {OPTIONS.map((o) => {
        const on = o.id === choice;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => set(o.id)}
            className={`relative z-10 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors ${on ? 'text-ink' : 'text-muted hover:text-ink'}`}
          >
            <span key={on ? 'on' : 'off'} className={on ? 'app-pop' : ''}><o.icon size={14} aria-hidden /></span>
            {t.theme[o.key]}
          </button>
        );
      })}
    </div>
  );
}

/** The swatch for each colour theme: the gradient its buttons and highlights use. */
const SWATCH: Record<Accent, string> = {
  sapphire: 'linear-gradient(135deg, #2f5bea, #7c3aed)',
  aquamarine: 'linear-gradient(135deg, #0f766e, #22d3ee)',
  rubellite: 'linear-gradient(135deg, #be185d, #f472b6)',
  onyx: 'linear-gradient(135deg, #1c1917, #a8a29e)',
};

/** How big the letter on each text size's button is: fixed, so the four always show the difference. */
const SAMPLE: Record<TextSize, string> = { small: '0.8rem', normal: '1rem', large: '1.25rem', xlarge: '1.55rem' };

/** The text size: four buttons with a letter that grows. */
export function TextSizePicker() {
  const { t, lang } = useI18n();
  const { size, set } = useTextSize();
  return (
    <div role="radiogroup" aria-label={t.theme.textSize} className="grid max-w-md grid-cols-4 gap-2">
      {TEXT_SIZES.map((s) => {
        const on = s === size;
        return (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => set(s)}
            className={`flex min-w-0 flex-col items-center justify-between gap-1 rounded-2xl border px-1 py-2 transition-colors ${on ? 'border-blue/50 bg-blue-pale text-ink' : 'border-line bg-surface text-muted hover:text-ink'}`}
          >
            <span aria-hidden className="grid h-8 place-items-center font-bold leading-none" style={{ fontSize: SAMPLE[s] }}>{lang === 'en' ? 'A' : 'ئا'}</span>
            <span className="text-center text-2xs font-semibold leading-tight">{t.theme.sizes[s]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The colour theme: four round swatches; the chosen one has a ring and a tick. */
export function AccentPicker() {
  const { t } = useI18n();
  const { accent, set } = useAccent();
  return (
    <div role="radiogroup" aria-label={t.theme.accent} className="flex flex-wrap gap-2">
      {ACCENTS.map((a) => {
        const on = a === accent;
        return (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => set(a)}
            className={`group flex items-center gap-2 rounded-2xl border py-1.5 ps-1.5 pe-3 text-xs font-semibold transition-colors ${on ? 'border-blue/50 bg-blue-pale text-ink' : 'border-line bg-surface text-muted hover:text-ink'}`}
          >
            <span aria-hidden className={`grid size-7 place-items-center rounded-full text-white transition-transform group-hover:scale-105 ${on ? 'ring-2 ring-blue ring-offset-2 ring-offset-surface-solid' : ''}`} style={{ backgroundImage: SWATCH[a] }}>
              {on && <Check size={14} strokeWidth={3} />}
            </span>
            {t.theme.accents[a]}
          </button>
        );
      })}
    </div>
  );
}
