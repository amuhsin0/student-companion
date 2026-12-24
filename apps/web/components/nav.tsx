'use client';

import {
  Bell, BookOpen, CalendarDays, ChevronsLeft, Flame, GraduationCap, LayoutDashboard, LineChart, Settings, Sparkles, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NAV, type NavSlug } from '@/lib/nav';
import { useUnread } from '@/lib/notifications';
import { currentUniversity } from '@/lib/me';
import { useProgress } from '@/lib/progress';
import { useNavMini } from '@/lib/theme';
import { useI18n } from './i18n-provider';
import { LanguageMenu } from './language-switcher';
import { ThemeToggle } from './theme-toggle';
import { UserMenu } from './user-menu';

export const NAV_ICONS: Record<NavSlug, LucideIcon> = {
  dashboard: LayoutDashboard,
  planner: CalendarDays,
  courses: GraduationCap,
  tutor: Sparkles,
  library: BookOpen,
  progress: LineChart,
  notifications: Bell,
  settings: Settings,
};

function useActive() {
  const path = usePathname();
  return (slug: string) => path === `/${slug}` || path.startsWith(`/${slug}/`);
}

function Badge({ n, className = '' }: { n: number; className?: string }) {
  if (!n) return null;
  return <span key={n} className={`app-badge grid h-5 min-w-5 place-items-center rounded-full bg-error-fill px-1.5 text-2xs font-semibold leading-none text-white ring-2 ring-surface-solid ${className}`}>{n > 99 ? '99+' : n}</span>;
}

/** The ZANORA mark and name, as at the top of the sidebar. When the sidebar is folded, only the mark shows. */
function Brand({ small = false }: { small?: boolean }) {
  const { t } = useI18n();
  return (
    <Link href="/dashboard" className="group flex min-w-0 items-center gap-2.5" aria-label={t.nav.goHome}>
      <img src="/emblem.png" alt="" width={small ? 28 : 40} height={small ? 28 : 40} className={`${small ? 'size-7 rounded-lg' : 'size-10 rounded-2xl'} shrink-0 shadow-sm ring-1 ring-line transition-transform duration-300 group-hover:rotate-[-6deg] group-hover:scale-105`} />
      <span className={`min-w-0 leading-tight ${small ? '' : 'nav-label'}`}>
        <span className={`block font-extrabold tracking-[0.14em] text-ink ${small ? 'text-sm' : 'text-base'}`}>ZANORA</span>
        {!small && <span className="block truncate text-2xs font-medium text-muted">{t.nav.studyCompanion}</span>}
      </span>
    </Link>
  );
}

/** Where the sliding highlight sits: the top and height of the chosen link, measured after each change of page or width. */
function useHighlight(path: string) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const root = box.current;
    const measure = () => {
      const link = root?.querySelector<HTMLElement>('[aria-current="page"]');
      setAt(link ? { top: link.offsetTop, height: link.offsetHeight } : null);
    };
    measure();
    // Folding the sidebar and late fonts change the links' size: follow them.
    const watch = new ResizeObserver(measure);
    if (root) watch.observe(root);
    return () => watch.disconnect();
  }, [path]);
  return { box, at };
}

/**
 * The menu on computers: a pane of glass that floats beside the screen. It folds down to its icons (the names then show as
 * tooltips and stay for screen readers); the choice is kept on this device.
 */
export function Sidebar() {
  const { t, fill } = useI18n();
  const active = useActive();
  const unread = useUnread();
  const { mini, toggle } = useNavMini();
  const { box, at } = useHighlight(usePathname());
  return (
    <div className="app-sidebar sticky top-0 hidden h-dvh shrink-0 p-3 md:block">
      <nav aria-label={t.nav.main} className="glass-panel flex h-full flex-col overflow-y-auto overflow-x-hidden rounded-[28px] p-3">
        <div className="nav-brand mb-6 flex items-center gap-2 px-1.5 pt-1.5">
          <span className="min-w-0 flex-1"><Brand /></span>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!mini}
            aria-label={mini ? t.nav.expand : t.nav.collapse}
            title={mini ? t.nav.expand : t.nav.collapse}
            className="nav-fold grid size-8 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-bg-subtle hover:text-ink"
          >
            <ChevronsLeft size={17} aria-hidden />
          </button>
        </div>
        <p className="nav-label mb-2 px-3 text-2xs font-semibold uppercase tracking-wider text-muted/80">{t.nav.menu}</p>
        <div ref={box} className="relative flex flex-col gap-1">
          {/* The highlight glides to the chosen tab: a pill in the colour theme's gradient, with a soft glow. */}
          <span
            aria-hidden
            className="app-indicator tone-navy pointer-events-none absolute inset-x-0 top-0 rounded-2xl shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_10px_24px_-10px_rgb(var(--accent-rgb)/0.9)]"
            style={{ transform: `translateY(${at?.top ?? 0}px)`, height: at?.height ?? 0, opacity: at ? 1 : 0 }}
          />
          {NAV.map((item) => {
            const Icon = NAV_ICONS[item.slug];
            const on = active(item.slug);
            const tutor = item.slug === 'tutor';
            const name = t.nav.items[item.slug].label;
            return (
              <Link
                key={item.slug}
                href={`/${item.slug}`}
                aria-current={on ? 'page' : undefined}
                title={mini ? name : undefined}
                className={`nav-link app-nav-link relative flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  on ? 'text-white' : 'text-muted hover:bg-bg-subtle hover:text-ink'
                }`}
              >
                <span key={on ? 'on' : 'off'} className={`relative grid place-items-center ${on ? 'app-pop' : ''} ${tutor && !on ? 'app-tutor-glow' : ''}`}>
                  <Icon size={19} aria-hidden className={tutor && !on ? 'text-ai' : undefined} />
                  {item.slug === 'notifications' && unread > 0 && <span aria-hidden className="nav-dot absolute -end-1 -top-1 hidden size-2.5 rounded-full bg-error-fill ring-2 ring-surface-solid" />}
                </span>
                <span className="nav-label flex-1">{name}</span>
                {tutor && <span className={`nav-wide rounded-md px-1.5 py-0.5 text-3xs font-bold tracking-wide ${on ? 'bg-white/20 text-white' : 'bg-ai/10 text-ai'}`}>{t.nav.ai}</span>}
                {item.slug === 'notifications' && <Badge n={unread} className="nav-wide" />}
                {item.slug === 'notifications' && unread > 0 && <span className="sr-only">{fill(t.nav.unread, { n: unread })}</span>}
              </Link>
            );
          })}
        </div>
        <div className="mt-auto space-y-3 pt-4">
          <StreakCard />
          <div className="nav-wide space-y-3">
            <ThemeToggle />
            <LanguageMenu />
          </div>
          <div className="nav-mini-only hidden justify-center">
            <LanguageMenu iconOnly />
          </div>
          <UserMenu />
        </div>
      </nav>
    </div>
  );
}

/** The study streak, at the foot of the sidebar: days in a row with study, and a nudge to keep it (or start one). */
function StreakCard() {
  const { t, plural } = useI18n();
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    currentUniversity().then(setUni);
  }, []);
  const p = useProgress(uni);
  if (!p) return null;
  const n = p.totals.streak;
  return (
    <Link href="/progress" title={plural(t.progress.streak, n)} className="nav-user group flex items-center gap-3 rounded-2xl border border-line bg-bg-subtle p-2.5 transition-colors hover:border-blue/30">
      <span aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-xl text-white ${n ? 'bg-gradient-to-br from-[#fb923c] to-[#f43f5e] shadow-[0_8px_18px_-8px_#f43f5e]' : 'bg-gradient-to-br from-[#94a3b8] to-[#64748b]'}`}>
        <Flame size={18} className={n ? 'flame' : undefined} />
      </span>
      <span className="nav-label min-w-0 flex-1 leading-tight">
        <span className="block text-sm font-bold text-ink">{n ? plural(t.progress.streak, n) : t.progress.dayStreak}</span>
        <span className="block truncate text-xs text-muted">{n ? t.dashboard.streakKeep : t.dashboard.streakStart}</span>
      </span>
    </Link>
  );
}

export function BottomBar() {
  const { t, dir } = useI18n();
  const active = useActive();
  const items = NAV.filter((i) => i.mobile);
  const at = items.findIndex((i) => active(i.slug));
  return (
    <nav aria-label={t.nav.main} className="glass-panel fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 grid grid-cols-5 rounded-[26px] px-1 md:hidden">
      {/* A pill in the colour theme's gradient glides to the chosen tab (leftwards in right-to-left languages). */}
      <span
        aria-hidden
        className="app-indicator pointer-events-none absolute start-1 top-0 flex h-full w-[calc((100%-0.5rem)/5)] justify-center"
        style={{ transform: `translateX(${Math.max(at, 0) * 100 * (dir === 'rtl' ? -1 : 1)}%)`, opacity: at < 0 ? 0 : 1 }}
      >
        <span key={at} className="app-drop tone-navy mt-2 h-8 w-14 rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.4),0_8px_20px_-8px_rgb(var(--accent-rgb))]" />
      </span>
      {items.map((item) => {
        const Icon = NAV_ICONS[item.slug];
        const on = active(item.slug);
        return (
          <Link
            key={item.slug}
            href={`/${item.slug}`}
            aria-current={on ? 'page' : undefined}
            className={`relative flex flex-col items-center gap-1 pb-2 pt-2 text-[length:min(var(--text-2xs),0.76rem)] font-semibold transition-colors active:scale-95 ${on ? 'text-ink' : 'text-muted'}`}
          >
            <span key={on ? 'on' : 'off'} className={`grid h-8 place-items-center ${on ? 'app-hop text-white' : ''}`}>
              <Icon size={20} aria-hidden />
            </span>
            <span className="max-w-full truncate px-0.5">{t.nav.items[item.slug].short}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Phones only: the brand, and the screens that are not in the bottom bar (Progress, Notifications, Settings). */
export function TopBar() {
  const { t, fill } = useI18n();
  const active = useActive();
  const unread = useUnread();
  const items = NAV.filter((i) => !i.mobile);
  return (
    <header className="sticky top-0 z-20 px-3 pt-3 md:hidden">
      <div className="glass-panel bar-forms relative isolate flex items-center gap-1 rounded-[22px] px-3 py-2">
      <span aria-hidden className="bar-glass glass-panel absolute inset-0 -z-10 rounded-[22px]" />
      <span className="flex-1">
        <Brand small />
      </span>
      {items.map((item) => {
        const Icon = NAV_ICONS[item.slug];
        const on = active(item.slug);
        const name = t.nav.items[item.slug].label;
        const label = item.slug === 'notifications' && unread ? fill(t.nav.labelUnread, { label: name, n: unread }) : name;
        return (
          <Link key={item.slug} href={`/${item.slug}`} aria-label={label} aria-current={on ? 'page' : undefined} className={`relative grid h-9 w-9 place-items-center rounded-xl transition-colors ${on ? 'tone-navy text-white shadow-md' : 'text-muted hover:bg-bg-subtle hover:text-ink'}`}>
            <span key={on ? 'on' : 'off'} className={on ? 'app-pop' : ''}>
              <Icon size={19} aria-hidden />
            </span>
            {item.slug === 'notifications' && <Badge n={unread} className="absolute -end-1 -top-1 h-4 min-w-4 px-1 text-3xs" />}
          </Link>
        );
      })}
      </div>
    </header>
  );
}
