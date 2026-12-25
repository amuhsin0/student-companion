'use client';

import { Check, Monitor, Moon, Palette, Sun } from '@/components/icons';
import { useEffect, useState } from 'react';
import { BACKDROPS, shadesOf } from '@/lib/backdrop';
import { ACCENTS, TEXT_SIZES, useAccent, useBackdrop, useTextSize, useTheme, type Accent, type TextSize, type ThemeChoice } from '@/lib/theme';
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
            <span key={on ? 'on' : 'off'} className={on ? 'app-pop' : ''}><o.icon size={17} aria-hidden /></span>
            {t.theme[o.key]}
          </button>
        );
      })}
    </div>
  );
}

/** The colour, the background and the text size as they are now: for the box that opens each. */
export function LookNow({ of }: { of: 'accent' | 'background' | 'textSize' }) {
  const { t, lang } = useI18n();
  const { accent } = useAccent();
  const { color } = useBackdrop();
  const { size } = useTextSize();
  const known = BACKDROPS.find((b) => b.color === color);
  const name = of === 'accent' ? t.theme.accents[accent] : of === 'background' ? (known ? t.theme.backgrounds[known.id] : t.theme.ownColour) : t.theme.sizes[size];
  return (
    <>
      <span
        aria-hidden
        className={`grid size-11 shrink-0 place-items-center font-extrabold shadow-[inset_0_1.5px_0_rgb(255_255_255/0.4),0_6px_14px_-6px_rgb(0_0_0/0.5)] ${of === 'accent' ? 'rounded-full' : 'rounded-2xl'} ${of === 'textSize' ? 'border border-line bg-surface-solid text-ink' : ''}`}
        style={of === 'textSize' ? { fontSize: SAMPLE[size] } : { background: of === 'background' && color ? color : SWATCH[accent] }}
      >
        {of === 'textSize' && (lang === 'en' ? 'A' : 'ئا')}
      </span>
      <span className="min-w-0 flex-1 text-start">
        <span className="block font-bold leading-tight text-ink">{t.theme[of]}</span>
        <span className="block truncate text-sm text-muted">{name}</span>
      </span>
    </>
  );
}

/** The swatch for each colour theme: the gradient its buttons and highlights use. */
const SWATCH: Record<Accent, string> = {
  sapphire: 'linear-gradient(135deg, #2f5bea, #7c3aed)',
  aquamarine: 'linear-gradient(135deg, #0f766e, #22d3ee)',
  rubellite: 'linear-gradient(135deg, #be185d, #f472b6)',
  onyx: 'linear-gradient(135deg, #1c1917, #a8a29e)',
  lapis: 'linear-gradient(135deg, #1d4ed8, #38bdf8)',
  larimar: 'linear-gradient(135deg, #3a6677, #497888)',
  emerald: 'linear-gradient(135deg, #065f46, #059669)',
  jade: 'linear-gradient(135deg, #376650, #4f8a69)',
  peridot: 'linear-gradient(135deg, #3f6212, #65a30d)',
  citrine: 'linear-gradient(135deg, #92400e, #f59e0b)',
  carnelian: 'linear-gradient(135deg, #c2410c, #f97316)',
  agate: 'linear-gradient(135deg, #7a4a2c, #a8714a)',
  ruby: 'linear-gradient(135deg, #9f1239, #dc2626)',
  quartz: 'linear-gradient(135deg, #8a4459, #b5667f)',
  amethyst: 'linear-gradient(135deg, #7e22ce, #9333ea)',
  iolite: 'linear-gradient(135deg, #55508c, #6f66ad)',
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

/** The colour theme: a round swatch for each; the chosen one has a ring and a tick. */
export function AccentPicker() {
  const { t } = useI18n();
  const { accent, set } = useAccent();
  return (
    <div role="radiogroup" aria-label={t.theme.accent} className="grid grid-cols-4 gap-x-0.5 gap-y-3 sm:grid-cols-8">
      {ACCENTS.map((a) => {
        const on = a === accent;
        return (
          <button key={a} type="button" role="radio" aria-checked={on} onClick={() => set(a)} className="group flex min-w-0 flex-col items-center gap-1.5 self-start py-1 active:scale-95">
            <span aria-hidden className={`grid size-12 place-items-center rounded-full text-white shadow-[inset_0_1.5px_0_rgb(255_255_255/0.4),0_6px_14px_-6px_rgb(0_0_0/0.5)] transition-transform group-hover:scale-105 ${on ? 'ring-3 ring-ink ring-offset-3 ring-offset-surface-solid' : ''}`} style={{ backgroundImage: SWATCH[a] }}>
              {on && <Check size={24} className="app-pop" />}
            </span>
            <span className={`text-center text-2xs leading-tight [overflow-wrap:normal] ${on ? 'font-extrabold text-ink' : 'font-semibold text-muted'}`}>{t.theme.accents[a]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The colour behind the screens: small pictures of a screen in each, and one for any colour at all. */
export function BackdropPicker() {
  const { t } = useI18n();
  const { choice } = useTheme();
  const { accent } = useAccent();
  const { color, set } = useBackdrop();
  const [dark, setDark] = useState(false);
  // The pictures show the colours as they are in the light or dark it is now.
  useEffect(() => setDark(document.documentElement.dataset.theme === 'dark'), [choice]);
  const own = !!color && !BACKDROPS.some((b) => b.color === color);
  const sky = (c: string) => {
    const s = shadesOf(c, dark);
    return `radial-gradient(90% 70% at 85% 10%, ${s['--aurora-2']}, transparent 70%), radial-gradient(80% 60% at 5% 55%, ${s['--aurora-1']}, transparent 75%), ${s['--bg']}`;
  };
  const glass = dark ? 'bg-black/45' : 'bg-white/85';
  const line = dark ? 'bg-white/80' : 'bg-black/55';
  const Frame = ({ on, background }: { on: boolean; background: string }) => (
    <span aria-hidden style={{ background }} className={`relative block h-20 w-full overflow-hidden rounded-2xl border border-line shadow-sm transition-transform duration-200 group-hover:scale-[1.03] ${on ? 'outline-3 outline-offset-2 outline-ink' : ''}`}>
      <span className={`absolute inset-x-1.5 bottom-1.5 grid h-8 content-center gap-1 rounded-lg px-1.5 ${glass}`}>
        <span className={`h-1 w-3/4 rounded-full ${line}`} />
        <span className={`h-1 w-1/2 rounded-full opacity-60 ${line}`} />
      </span>
      {on && <span className="app-pop absolute end-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-surface-solid text-ink shadow"><Check size={15} /></span>}
    </span>
  );
  const label = (on: boolean) => `mt-1.5 block text-center text-2xs leading-tight ${on ? 'font-extrabold text-ink' : 'font-semibold text-muted'}`;
  return (
    <div role="radiogroup" aria-label={t.theme.background} className="grid grid-cols-3 gap-x-2.5 gap-y-3.5 min-[22rem]:grid-cols-4 sm:grid-cols-6">
      {BACKDROPS.map((b) => {
        const on = b.color === color;
        return (
          <button key={b.id} type="button" role="radio" aria-checked={on} onClick={() => set(b.color)} className="group min-w-0 self-start active:scale-95">
            <Frame on={on} background={b.color ? sky(b.color) : SWATCH[accent]} />
            <span className={label(on)}>{t.theme.backgrounds[b.id]}</span>
          </button>
        );
      })}
      {/* Any colour at all: the phone's own colour picker opens. */}
      <label
        style={{ background: own ? sky(color!) : 'linear-gradient(100deg, #b8405f, #b5622a, #6d7f2c, #2c7f6d, #3f64b8, #7d4bb0)' }}
        className={`sheen group relative col-span-full flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-line px-3.5 text-sm font-extrabold text-white shadow-sm active:scale-[0.98] ${own ? 'outline-3 outline-offset-2 outline-ink' : ''} ${own && !dark ? '!text-ink' : ''}`}
      >
        <span aria-hidden className="block-icon grid size-9 place-items-center rounded-xl"><Palette size={22} /></span>
        <span className="flex-1">{t.theme.ownColour}</span>
        {own && <span aria-hidden className="app-pop grid size-7 place-items-center rounded-full bg-surface-solid text-ink shadow"><Check size={17} /></span>}
        <input type="color" aria-label={t.theme.ownColour} value={color ?? '#497888'} onChange={(e) => set(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}
