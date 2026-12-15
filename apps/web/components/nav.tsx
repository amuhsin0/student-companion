'use client';

import {
  Bell, BookOpen, CalendarDays, GraduationCap, LayoutDashboard, LineChart, Settings, Sparkles, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLayoutEffect, useRef, useState } from 'react';
import { NAV } from '@/lib/nav';
import { useUnread } from '@/lib/notifications';
import { useI18n } from './i18n-provider';
import { LanguageMenu } from './language-switcher';
import { ThemeToggle } from './theme-toggle';
import { UserMenu } from './user-menu';

const ICONS: Record<string, LucideIcon> = {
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
  return <span key={n} className={`app-badge grid h-5 min-w-5 place-items-center rounded-full bg-error-fill px-1.5 text-[11px] font-semibold leading-none text-white ring-2 ring-surface ${className}`}>{n > 99 ? '99+' : n}</span>;
}

/** The ZANORA mark and name, as at the top of the sidebar. */
function Brand({ small = false }: { small?: boolean }) {
  const { t } = useI18n();
  return (
    <Link href="/dashboard" className="group flex items-center gap-2.5" aria-label={t.nav.goHome}>
      <img src="/emblem.png" alt="" width={small ? 28 : 36} height={small ? 28 : 36} className={`${small ? 'size-7 rounded-lg' : 'size-9 rounded-xl'} shadow-sm ring-1 ring-line transition-transform duration-300 group-hover:rotate-[-6deg] group-hover:scale-105`} />
      <span className="leading-tight">
        <span className={`block font-extrabold tracking-[0.14em] text-ink ${small ? 'text-sm' : 'text-base'}`}>ZANORA</span>
        {!small && <span className="block text-[11px] font-medium text-muted">{t.nav.studyCompanion}</span>}
      </span>
    </Link>
  );
}

/** Where the sliding highlight sits: the top and height of the chosen link, measured after each change of page. */
function useHighlight(path: string) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const link = box.current?.querySelector<HTMLElement>('[aria-current="page"]');
      setAt(link ? { top: link.offsetTop, height: link.offsetHeight } : null);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [path]);
  return { box, at };
}

export function Sidebar() {
  const { t, fill } = useI18n();
  const active = useActive();
  const unread = useUnread();
  const { box, at } = useHighlight(usePathname());
  return (
    <nav aria-label={t.nav.main} className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-y-auto border-e border-line bg-sidebar/85 p-4 backdrop-blur-xl md:flex">
      <div className="mb-7 px-2 pt-1">
        <Brand />
      </div>
      <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted/80">{t.nav.menu}</p>
      <div ref={box} className="relative flex flex-col gap-1">
        {/* The highlight glides to the chosen tab: a brand-gradient pill with a soft glow. */}
        <span
          aria-hidden
          className="app-indicator tone-navy pointer-events-none absolute inset-x-0 top-0 rounded-xl shadow-[0_8px_20px_-8px_rgb(37_99_235/0.75)]"
          style={{ transform: `translateY(${at?.top ?? 0}px)`, height: at?.height ?? 0, opacity: at ? 1 : 0 }}
        />
        {NAV.map((item) => {
          const Icon = ICONS[item.slug];
          const on = active(item.slug);
          const tutor = item.slug === 'tutor';
          return (
            <Link
              key={item.slug}
              href={`/${item.slug}`}
              aria-current={on ? 'page' : undefined}
              className={`app-nav-link relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                on ? 'text-white' : 'text-muted hover:bg-bg-subtle hover:text-ink'
              }`}
            >
              <span key={on ? 'on' : 'off'} className={`grid place-items-center ${on ? 'app-pop' : ''} ${tutor && !on ? 'app-tutor-glow' : ''}`}>
                <Icon size={18} aria-hidden className={tutor && !on ? 'text-ai' : undefined} />
              </span>
              <span className="flex-1">{t.nav.items[item.slug].label}</span>
              {tutor && <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${on ? 'bg-white/20 text-white' : 'bg-ai/10 text-ai'}`}>{t.nav.ai}</span>}
              {item.slug === 'notifications' && <Badge n={unread} />}
              {item.slug === 'notifications' && unread > 0 && <span className="sr-only">{fill(t.nav.unread, { n: unread })}</span>}
            </Link>
          );
        })}
      </div>
      <div className="mt-auto space-y-3">
        <ThemeToggle />
        <LanguageMenu />
        <UserMenu />
      </div>
    </nav>
  );
}

export function BottomBar() {
  const { t, dir } = useI18n();
  const active = useActive();
  const items = NAV.filter((i) => i.mobile);
  const at = items.findIndex((i) => active(i.slug));
  return (
    <nav aria-label={t.nav.main} className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-surface/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgb(15_23_42/0.35)] backdrop-blur-xl md:hidden">
      {/* A gradient pill behind the icon glides to the chosen tab (leftwards in right-to-left languages). */}
      <span
        aria-hidden
        className="app-indicator pointer-events-none absolute start-0 top-0 flex h-full w-1/5 justify-center"
        style={{ transform: `translateX(${Math.max(at, 0) * 100 * (dir === 'rtl' ? -1 : 1)}%)`, opacity: at < 0 ? 0 : 1 }}
      >
        <span className="tone-navy mt-1.5 h-8 w-14 rounded-full shadow-[0_6px_14px_-6px_rgb(37_99_235/0.8)]" />
      </span>
      {items.map((item) => {
        const Icon = ICONS[item.slug];
        const on = active(item.slug);
        return (
          <Link
            key={item.slug}
            href={`/${item.slug}`}
            aria-current={on ? 'page' : undefined}
            className={`relative flex flex-col items-center gap-1 py-2 text-[11px] font-semibold transition-colors active:scale-95 ${on ? 'text-blue' : 'text-muted'}`}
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
    <header className="sticky top-0 z-20 flex items-center gap-1 border-b border-line bg-surface/85 px-4 py-2 backdrop-blur-xl md:hidden">
      <span className="flex-1">
        <Brand small />
      </span>
      {items.map((item) => {
        const Icon = ICONS[item.slug];
        const on = active(item.slug);
        const name = t.nav.items[item.slug].label;
        const label = item.slug === 'notifications' && unread ? fill(t.nav.labelUnread, { label: name, n: unread }) : name;
        return (
          <Link key={item.slug} href={`/${item.slug}`} aria-label={label} aria-current={on ? 'page' : undefined} className={`relative grid h-9 w-9 place-items-center rounded-xl transition-colors ${on ? 'tone-navy text-white shadow-md' : 'text-muted hover:bg-bg-subtle hover:text-ink'}`}>
            <span key={on ? 'on' : 'off'} className={on ? 'app-pop' : ''}>
              <Icon size={19} aria-hidden />
            </span>
            {item.slug === 'notifications' && <Badge n={unread} className="absolute -end-1 -top-1 h-4 min-w-4 px-1 text-[10px]" />}
          </Link>
        );
      })}
    </header>
  );
}
