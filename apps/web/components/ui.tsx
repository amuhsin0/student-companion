'use client';

import { ArrowRight, type IconType } from '@/components/icons';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { onBackOnline, useOffline } from '@/lib/network';
import { useI18n } from './i18n-provider';
import { Logo } from './logo';
import { Sky } from './net-sky';

/** Sets CSS custom properties (delays, durations) that the animations in globals.css read. */
export const cssVars = (vars: Record<string, string | number>) => vars as CSSProperties;

export type Tone = 'navy' | 'blue' | 'indigo' | 'violet' | 'emerald' | 'amber' | 'sun' | 'rose' | 'slate';

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A gradient tile holding an icon: the colour says which part of the app this is. */
export function IconTile({ icon: Icon, tone = 'blue', size = 'md', className = '' }: { icon: IconType; tone?: Tone; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const box = size === 'sm' ? 'size-10 rounded-xl' : size === 'lg' ? 'size-15 rounded-[20px]' : 'size-12 rounded-2xl';
  const px = size === 'sm' ? 23 : size === 'lg' ? 35 : 28;
  return (
    <span aria-hidden className={`tone-${tone} on-tone tone-shadow grid shrink-0 place-items-center ${box} ${className}`}>
      <Icon size={px} />
    </span>
  );
}

/**
 * The title of a screen: its coloured icon, the name, a line about it, and any buttons on the right. On computers the glass
 * bar at the top already shows the name and icon, so here only the line about the screen and the buttons show (the name
 * stays for screen readers).
 */
export function PageHeader({ icon, title, subtitle, tone = 'blue', children }: {
  icon: IconType; title: ReactNode; subtitle?: ReactNode; tone?: Tone; children?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-start gap-x-3.5 gap-y-3.5 md:mb-5 md:items-center">
      <IconTile icon={icon} tone={tone} size="lg" className="page-icon md:hidden" />
      {/* Keeps room for the words: buttons that do not fit beside them go to the next line. */}
      <div className="min-w-[min(100%-5rem,18rem)] flex-1 self-center">
        <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-ink sm:text-3xl md:sr-only">{title}</h1>
        {subtitle && <p className="mt-1 text-sm leading-snug text-muted md:mt-0 md:max-w-3xl md:text-md md:leading-relaxed">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 max-sm:gap-1.5">{children}</div>}
    </header>
  );
}

/** Counts up to a number when it first shows (and glides when it changes). Screen readers hear only the final value. */
export function CountUp({ value, duration = 900, format = (n: number) => String(Math.round(n)) }: {
  value: number; duration?: number; format?: (n: number) => string;
}) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (reduced()) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const begin = from.current;
    let frame = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(begin + (value - begin) * eased);
      if (k < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      from.current = value;
    };
  }, [value, duration]);
  return (
    <>
      <span aria-hidden className="tabular-nums">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}

/** A ring that fills to a share (0 to 1), with anything in its middle. A `head` rides on the end of it. */
export function ProgressRing({ className = '', value, size = 112, stroke = 10, label, children, head, track = 'rgb(8 8 60 / 0.3)', from = '#fde68a', to = '#f59e0b' }: {
  className?: string; value: number; size?: number; stroke?: number; label: string; children?: ReactNode; head?: ReactNode; track?: string; from?: string; to?: string;
}) {
  const id = useId().replace(/:/g, '');
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const k = Math.max(0, Math.min(1, value || 0));
  return (
    <div className={`relative shrink-0 ${className}`} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" width={size} height={size} aria-hidden>
        <defs>
          <linearGradient id={`ring-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#ring-${id})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - k)} className="ring-in" style={cssVars({ '--c': c })}
        />
      </svg>
      {head && (
        <div aria-hidden className="turn-to absolute inset-0" style={{ transform: `rotate(${k * 360}deg)` }}>
          <div className="absolute left-1/2 grid -translate-x-1/2 -translate-y-1/2 place-items-center" style={{ top: stroke / 2 }}>{head}</div>
        </div>
      )}
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

/** A number at the top of a screen, on a block of its own colour: the icon, label, value, a small trend line if given, and where it leads. */
export function StatTile({ icon: Icon, tone, label, value, format, display, hint, href, warn, spark, className = '', onClick, pressed }: {
  icon: IconType; tone: Tone; label: string; value?: number; format?: (n: number) => string; display?: string; hint?: ReactNode;
  href?: string; warn?: boolean; spark?: number[]; className?: string; onClick?: () => void; pressed?: boolean;
}) {
  const color = `tone-${warn ? 'sun' : tone}`;
  const body = (
    <>
      {/* The icon stands large and faint in the far corner too. */}
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
        <Icon size={104} className="block-mark absolute -end-5 -top-5" />
      </span>
      <span aria-hidden className="block-icon grid size-12 place-items-center rounded-2xl">
        <Icon size={28} />
      </span>
      <span className="mt-1.5 line-clamp-2 text-sm font-bold leading-tight">{label}</span>
      <span className="flex items-end justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-3xl font-extrabold leading-tight tracking-tight">{value !== undefined ? <CountUp value={value} format={format} /> : display}</span>
          {hint && <span className="line-clamp-2 block text-xs font-semibold leading-snug">{hint}</span>}
        </span>
        {spark && spark.some((v) => v > 0) && <Sparkline values={spark} className="hidden h-9 w-20 shrink-0 sm:block" />}
      </span>
    </>
  );
  const cls = `${color} color-block group flex min-h-[9.5rem] min-w-0 flex-col gap-1 p-4 sm:p-5 ${className}`;
  if (href) return <Link href={href} className={`sheen app-lift ${cls}`}>{body}</Link>;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-pressed={pressed} className={`sheen app-lift text-start ${cls} ${pressed ? 'outline-3 outline-offset-3 outline-ink/70' : ''}`}>{body}</button>
    );
  }
  return <div className={cls}>{body}</div>;
}

/** A row of number cards: two across on phones, four on computers. */
export function StatRow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 [&>*]:min-w-0 ${className}`}>{children}</div>;
}

/** The head of a glass panel: its icon on a tile of colour (the theme's own, unless a tone is given), a bold title, a line under it, and a link or note on the far side. */
export function PanelHead({ icon: Icon, tone = 'navy', title, hint, aside, href, as: H = 'h2', className = '', thing }: {
  icon: IconType; tone?: Tone; title: ReactNode; hint?: ReactNode; aside?: ReactNode; href?: string; as?: 'h2' | 'h3'; className?: string;
  /** What the search calls this card, to light the whole of it up (lib/find.ts). */
  thing?: string;
}) {
  return (
    <div data-thing={thing} data-wide={thing ? '' : undefined} className={`flex flex-wrap items-start gap-x-3 gap-y-1 ${className}`}>
      <span aria-hidden className={`tone-${tone} on-tone tone-shadow grid size-11 shrink-0 place-items-center rounded-[15px]`}>
        <Icon size={26} />
      </span>
      <div className="min-w-[5.5rem] flex-1">
        <H className={`flex items-center text-lg font-extrabold leading-snug tracking-tight text-ink ${hint ? '' : 'min-h-11'}`}><span>{title}</span></H>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {aside && (href ? (
        <Link href={href} className="group mt-1.5 inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-pale px-3 py-1.5 text-xs font-bold text-blue hover:bg-blue-soft">
          {aside}<ArrowRight size={15} aria-hidden className="arrow-nudge rtl:-scale-x-100" />
        </Link>
      ) : <span className="mt-3 shrink-0 text-xs font-bold text-muted">{aside}</span>)}
    </div>
  );
}

/** A glass panel with a head, the way the dashboard lays out its parts. Without padding the body sits edge to edge. */
export function Panel({ icon, tone, title, hint, aside, href, className = '', bodyClassName = 'mt-4', flush = false, children }: {
  icon: IconType; tone?: Tone; title: ReactNode; hint?: ReactNode; aside?: ReactNode; href?: string; className?: string; bodyClassName?: string;
  flush?: boolean; children: ReactNode;
}) {
  return (
    <section className={`card flex min-w-0 flex-col ${flush ? 'overflow-hidden' : 'p-5'} ${className}`}>
      <PanelHead icon={icon} tone={tone} title={title} hint={hint} aside={aside} href={href} className={flush ? 'px-5 pt-5' : ''} />
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/** A small line of recent values (the last days' study minutes, say), drawn in the colour of the words round it. Decoration: the numbers are in the text. */
export function Sparkline({ values, className = '' }: { values: number[]; className?: string }) {
  const w = 86;
  const h = 34;
  const top = Math.max(...values, 1);
  const step = values.length > 1 ? (w - 4) / (values.length - 1) : 0;
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${(2 + i * step).toFixed(1)} ${(h - 3 - (v / top) * (h - 8)).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} aria-hidden className={className} preserveAspectRatio="none">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" pathLength={1} className="spark-draw" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** A grey shape that shimmers where content is still loading. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}

/** What a screen shows while its data loads: the shape of what is coming, and one line for screen readers. */
export function LoadingBlock({ label, rows = 3, tiles = false }: { label?: string; rows?: number; tiles?: boolean }) {
  const { t } = useI18n();
  return (
    <div role="status" className="space-y-4">
      <span className="sr-only">{label ?? t.common.loading}</span>
      {tiles && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
        </div>
      )}
      <div className="card space-y-3 p-5">
        <Skeleton className="h-4 w-1/3" />
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    </div>
  );
}

/** A small loading line inside a list or card. */
export function LoadingLine({ label, className = '' }: { label?: string; className?: string }) {
  const { t } = useI18n();
  return (
    <div role="status" className={`space-y-2 ${className}`}>
      <span className="sr-only">{label ?? t.common.loading}</span>
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  );
}

/** The brand's four-pointed star (from the logo), for decoration. */
export function Star({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} style={style}>
      <path fill="currentColor" d="M12 0c.6 5.6 3.4 9 12 12-8.6 3-11.4 6.4-12 12-.6-5.6-3.4-9-12-12C8.6 9 11.4 5.6 12 0z" />
    </svg>
  );
}

/** The picture on empty screens: the logo, floating, with twinkling stars. */
export function EmptyArt({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden className={`relative mx-auto grid h-28 w-36 place-items-center ${className}`}>
      <div className="absolute inset-x-8 bottom-0 h-3 rounded-full bg-blue-fill/30 blur-md" />
      <Logo className="app-float size-22 drop-shadow-lg" />
      <Star className="sparkle absolute right-1 top-1 size-6 text-gold" style={cssVars({ '--t': '2.6s' })} />
      <Star className="sparkle absolute left-2 top-8 size-4 text-blue" style={cssVars({ '--t': '3.2s', '--d': '-1s' })} />
    </div>
  );
}

/** What a screen or list shows when there is nothing in it yet, and the way forward. */
export function EmptyState({ title, body, action, compact = false }: { title: string; body: ReactNode; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center text-center ${compact ? 'px-5 py-8' : 'card px-6 py-12'}`}>
      <EmptyArt className={compact ? 'mb-3 scale-90' : 'mb-5'} />
      <h2 className="text-lg font-extrabold tracking-tight text-ink">{title}</h2>
      <div className="mt-1.5 max-w-md text-sm text-muted">{body}</div>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/**
 * A red box that says something went wrong, with a way to try again. What this device has not saved, offline, is nothing wrong: then
 * it is a quiet word under a little moon, and it is tried again by itself when the internet is back.
 */
export function ErrorNote({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const { t } = useI18n();
  const offline = useOffline();
  const again = useRef(onRetry);
  again.current = onRetry;
  const night = text === t.errors.offline;
  useEffect(() => (night ? onBackOnline(() => again.current?.()) : undefined), [night]);
  if (night && offline) {
    return (
      <div role="status" className="fade-in mx-auto flex max-w-xs flex-col items-center gap-3 py-8 text-center">
        <span data-mode="night" className="net net-big"><span aria-hidden className="net-shoot" /><Sky className="h-14 w-20" /></span>
        <p className="text-sm font-semibold text-muted">{t.offline.notHere}</p>
      </div>
    );
  }
  return (
    <div role="alert" className="shake flex flex-wrap items-center gap-3 rounded-2xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-ink">
      <span className="flex-1">{text}</span>
      {onRetry && <button type="button" onClick={onRetry} className="btn-ghost px-3 py-1 text-xs">{t.common.tryAgain}</button>}
    </div>
  );
}

/**
 * A row of choices where one is picked (Day/Week, the library's tabs): a pill slides to the chosen one.
 * Works as tabs for screen readers when `tabs` is set, otherwise as a radio group.
 */
export function Segmented<T extends string>({ options, value, onChange, label, tabs = false, size = 'md' }: {
  options: { id: T; label: ReactNode; icon?: IconType; count?: number; alert?: boolean }[];
  value: T; onChange: (v: T) => void; label: string; tabs?: boolean; size?: 'sm' | 'md';
}) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    let held = false; // The student is sliding the row themselves: leave it where they put it.
    const measure = () => {
      const el = root.querySelector<HTMLElement>('[data-on="true"]');
      setAt(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
      // Chosen elsewhere (a tile, a link), it may be past the edge of a row that is wider than the screen.
      const on = el?.getBoundingClientRect();
      const row = root.getBoundingClientRect();
      if (on && !held && (on.left < row.left || on.right > row.right)) root.scrollBy({ left: on.left + on.width / 2 - row.left - row.width / 2, behavior: 'smooth' });
    };
    const hold = () => { held = true; };
    root.addEventListener('touchstart', hold, { passive: true });
    root.addEventListener('wheel', hold, { passive: true });
    measure();
    // Counts arrive after the first paint and fonts can load late: follow every button's size.
    const watch = new ResizeObserver(measure);
    root.querySelectorAll('button').forEach((button) => watch.observe(button));
    return () => {
      watch.disconnect();
      root.removeEventListener('touchstart', hold);
      root.removeEventListener('wheel', hold);
    };
  }, [value, options.length]);
  return (
    <div ref={box} role={tabs ? 'tablist' : 'radiogroup'} aria-label={label} className="relative inline-flex max-w-full overflow-x-auto rounded-2xl border border-line bg-surface p-1 shadow-sm">
      <span
        aria-hidden
        className="app-indicator tone-navy absolute inset-y-1 left-0 rounded-xl shadow-[0_8px_18px_-8px_rgb(var(--accent-rgb)/0.9)]"
        style={{ transform: `translateX(${at?.left ?? 0}px)`, width: at?.width ?? 0, opacity: at ? 1 : 0, transition: 'transform 0.45s cubic-bezier(0.34, 1.3, 0.64, 1), width 0.35s ease, opacity 0.2s ease' }}
      />
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            data-on={on}
            role={tabs ? 'tab' : 'radio'}
            {...(tabs ? { 'aria-selected': on } : { 'aria-checked': on })}
            onClick={() => onChange(o.id)}
            className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl font-bold transition-colors ${size === 'sm' ? 'px-2.5 py-1.5 text-xs sm:px-3' : 'px-3 py-2 text-sm sm:px-4'} ${on ? 'text-white' : 'text-muted hover:text-ink'}`}
          >
            {o.icon && <o.icon size={size === 'sm' ? 16 : 18} aria-hidden />}
            {o.label}
            {o.count !== undefined && o.count > 0 && (
              <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-2xs font-bold ${on ? 'bg-black/20 text-white' : o.alert ? 'bg-gold-soft text-gold-ink' : 'bg-bg-subtle text-muted'}`}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** An on/off switch. Its name comes from the text beside it. */
export function Switch({ on, labelledBy, disabled, onToggle }: { on: boolean; labelledBy: string; disabled?: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={onToggle}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 before:absolute before:-inset-2 disabled:opacity-60 ${on ? 'bg-blue-fill' : 'bg-line'}`}
    >
      <span className={`absolute start-0.5 top-0.5 size-5 rounded-full bg-white shadow-md transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.4,0.64,1)] motion-reduce:transition-none ${on ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'}`} />
    </button>
  );
}

/** A round tick box that draws its tick and gives a little burst when something is done. */
export function DoneBox({ done, label, disabled, onToggle, size = 'md' }: {
  done: boolean; label: string; disabled?: boolean; onToggle: (el: HTMLButtonElement) => void; size?: 'sm' | 'md';
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={done}
      disabled={disabled}
      onClick={(e) => onToggle(e.currentTarget)}
      className={`relative z-10 grid shrink-0 place-items-center rounded-lg border-2 transition-all duration-200 before:absolute before:-inset-2 active:scale-90 disabled:cursor-wait ${size === 'sm' ? 'size-5' : 'size-6'} ${
        done ? 'border-success-fill bg-success-fill text-white' : 'border-line bg-surface hover:border-blue hover:shadow-[0_0_0_4px_rgb(var(--accent-rgb)/0.14)]'
      }`}
    >
      {done && (
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
          <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="check-draw" />
        </svg>
      )}
    </button>
  );
}
