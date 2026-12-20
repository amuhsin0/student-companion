'use client';

import { useI18n } from './i18n-provider';

/** The moment between opening the app and seeing your day: the emblem breathing, and a bar sweeping beneath it. */
export function Splash({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div className="app-shell grid min-h-dvh place-items-center px-6" role="status">
      <div className="fade-in flex flex-col items-center">
        <div className="relative">
          <span aria-hidden className="pulse-dot absolute inset-0 rounded-3xl" />
          <img src="/emblem.png" alt="" width={80} height={80} className="welcome-bob relative size-20 rounded-3xl shadow-xl ring-1 ring-line" />
        </div>
        <p className="mt-6 text-lg font-bold tracking-[0.2em] text-ink" dir="ltr">ZANORA</p>
        <div aria-hidden className="mt-4 h-1 w-40 overflow-hidden rounded-full bg-line">
          <div className="splash-bar h-full w-1/3 rounded-full bg-gradient-to-r from-blue-fill via-fill-2 to-gold" />
        </div>
        <span className="sr-only">{label ?? t.account.opening}</span>
      </div>
    </div>
  );
}
