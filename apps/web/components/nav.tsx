'use client';

import {
  Bell, BookOpen, CalendarDays, GraduationCap, LayoutDashboard, LineChart, Settings, Sparkles, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV } from '@/lib/nav';
import { useUnread } from '@/lib/notifications';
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
  return <span className={`grid h-5 min-w-5 place-items-center rounded-full bg-error px-1.5 text-[11px] font-semibold leading-none text-white ${className}`}>{n > 99 ? '99+' : n}</span>;
}

export function Sidebar() {
  const active = useActive();
  const unread = useUnread();
  return (
    <nav aria-label="Main" className="hidden md:flex w-64 shrink-0 flex-col gap-1 border-r border-line bg-sidebar p-4">
      <div className="mb-6 flex items-center gap-2 px-2 text-lg font-semibold text-ink">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-blue text-white"><BookOpen size={18} aria-hidden /></span>
        Student Companion
      </div>
      {NAV.map((item) => {
        const Icon = ICONS[item.slug];
        const on = active(item.slug);
        return (
          <Link
            key={item.slug}
            href={`/${item.slug}`}
            aria-current={on ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              on ? 'bg-blue-pale text-blue' : 'text-muted hover:bg-bg-subtle hover:text-ink'
            }`}
          >
            <Icon size={18} aria-hidden className={item.slug === 'tutor' && !on ? 'text-ai' : undefined} />
            <span className="flex-1">{item.label}</span>
            {item.slug === 'notifications' && <Badge n={unread} />}
            {item.slug === 'notifications' && unread > 0 && <span className="sr-only">{unread} unread</span>}
          </Link>
        );
      })}
      <UserMenu />
    </nav>
  );
}

export function BottomBar() {
  const active = useActive();
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      {NAV.filter((i) => i.mobile).map((item) => {
        const Icon = ICONS[item.slug];
        const on = active(item.slug);
        return (
          <Link
            key={item.slug}
            href={`/${item.slug}`}
            aria-current={on ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 py-2 text-[11px] font-medium ${on ? 'text-blue' : 'text-muted'}`}
          >
            <Icon size={20} aria-hidden />
            {item.mobile}
          </Link>
        );
      })}
    </nav>
  );
}

/** Phones only: the screens that are not in the bottom bar (Progress, Notifications, Settings). */
export function TopBar() {
  const active = useActive();
  const unread = useUnread();
  const items = NAV.filter((i) => !i.mobile);
  return (
    <header className="sticky top-0 z-10 flex items-center gap-1 border-b border-line bg-surface/95 px-4 py-2 backdrop-blur md:hidden">
      <span className="flex flex-1 items-center gap-2 text-sm font-semibold text-ink">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-blue text-white"><BookOpen size={15} aria-hidden /></span>
        Student Companion
      </span>
      {items.map((item) => {
        const Icon = ICONS[item.slug];
        const on = active(item.slug);
        const label = item.slug === 'notifications' && unread ? `${item.label}, ${unread} unread` : item.label;
        return (
          <Link key={item.slug} href={`/${item.slug}`} aria-label={label} aria-current={on ? 'page' : undefined} className={`relative grid h-9 w-9 place-items-center rounded-lg ${on ? 'bg-blue-pale text-blue' : 'text-muted hover:text-ink'}`}>
            <Icon size={19} aria-hidden />
            {item.slug === 'notifications' && <Badge n={unread} className="absolute -right-0.5 -top-0.5 h-4 min-w-4 px-1 text-[10px]" />}
          </Link>
        );
      })}
    </header>
  );
}
