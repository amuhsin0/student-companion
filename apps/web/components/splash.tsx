'use client';

import { useI18n } from './i18n-provider';
import { Star, cssVars } from './ui';

/** The moment between opening the app and seeing your day: the emblem on a pane of glass in the sky, with stars circling it. */
export function Splash({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div className="app-shell grid min-h-dvh place-items-center px-6" role="status">
      <div className="fade-in flex flex-col items-center">
        <div className="relative grid size-48 place-items-center">
          <span aria-hidden className="halo absolute inset-2 rounded-full bg-[radial-gradient(circle,rgb(var(--accent-rgb)/0.5),transparent_68%)]" />
          <span aria-hidden className="splash-orbit absolute inset-3 rounded-full border border-blue/25">
            <Star className="absolute -top-2 left-1/2 size-4 -translate-x-1/2 text-gold" />
          </span>
          <span aria-hidden className="splash-orbit absolute inset-8 rounded-full border border-blue/15" style={cssVars({ '--t': '5s', '--turn': '-360deg' })}>
            <Star className="absolute -bottom-1.5 left-1/2 size-3 -translate-x-1/2 text-blue" />
          </span>
          <span className="glass-float welcome-bob relative rounded-[1.9rem] p-2.5">
            <img src="/emblem.png" alt="" width={72} height={72} className="size-18 rounded-3xl" />
          </span>
        </div>
        <p className="mt-3 text-xl font-extrabold tracking-[0.28em] text-ink" dir="ltr">ZANORA</p>
        <div aria-hidden className="mt-4 h-1 w-36 overflow-hidden rounded-full bg-bg-subtle">
          <div className="splash-bar h-full w-1/3 rounded-full bg-gradient-to-r from-blue-fill via-fill-2 to-gold" />
        </div>
        <span className="sr-only">{label ?? t.account.opening}</span>
      </div>
    </div>
  );
}
