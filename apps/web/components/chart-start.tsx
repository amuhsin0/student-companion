'use client';

import Link from 'next/link';
import { ArrowRight, BarChart3 } from './icons';
import { useI18n } from './i18n-provider';
import { cssVars } from './ui';

const GHOSTS = [34, 52, 28, 66, 46, 78, 58];

/** What a study-time chart shows before there is any time to draw: faint bars that grow in, and where to begin. */
export function ChartStart({ className = '' }: { className?: string }) {
  const { t } = useI18n();
  return (
    <div className={`relative grid min-h-48 place-items-center overflow-hidden rounded-2xl border border-line bg-bg-subtle ${className}`}>
      <div aria-hidden className="absolute inset-x-4 bottom-0 top-4 flex items-end gap-2 sm:gap-3.5">
        {GHOSTS.map((h, i) => (
          <span key={i} className="grow-up flex-1 rounded-t-xl bg-gradient-to-t from-blue-fill/20 to-fill-2/5" style={{ height: `${h}%`, ...cssVars({ '--i': i * 2 }) }} />
        ))}
      </div>
      <div className="relative flex max-w-72 flex-col items-center px-4 py-5 text-center">
        <span aria-hidden className="tone-blue tone-shadow app-pop grid size-12 place-items-center rounded-2xl text-white"><BarChart3 size={26} /></span>
        <p className="mt-3 text-base font-extrabold text-ink">{t.progress.chartStart}</p>
        <p className="mt-1 text-sm text-muted">{t.progress.chartStartBody}</p>
        <Link href="/planner" className="btn-primary mt-3">{t.nav.items.planner.label}<ArrowRight size={18} aria-hidden className="rtl:-scale-x-100" /></Link>
      </div>
    </div>
  );
}
