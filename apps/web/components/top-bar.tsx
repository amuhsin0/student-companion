'use client';

import { Bell, Moon, Search, Sun } from '@/components/icons';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { NAV, type NavSlug } from '@/lib/nav';
import { useUnread } from '@/lib/notifications';
import { openSearch } from '@/lib/search-state';
import { useTheme } from '@/lib/theme';
import { useAuth } from './auth-provider';
import { useI18n } from './i18n-provider';
import { LanguageMenu } from './language-switcher';
import { MyFace } from './my-face';
import { NAV_ICONS } from './nav';

function useSlug(): NavSlug | undefined {
  const path = usePathname();
  return NAV.find((i) => path === `/${i.slug}` || path.startsWith(`/${i.slug}/`))?.slug;
}

/**
 * Computers only: a bar of glass above every signed-in screen. The screen's name and today's date, the search
 * (components/search.tsx; also Ctrl K or ⌘K), the language, light or dark, notifications and the account.
 */
export function DesktopTopBar() {
  const { t, fill, date } = useI18n();
  const { user } = useAuth();
  const slug = useSlug();
  const unread = useUnread();
  const name = user.displayName ?? user.email;
  const Icon = slug ? NAV_ICONS[slug] : undefined;

  return (
    <header className="glass-panel mb-6 hidden items-center gap-3 rounded-[22px] py-2.5 pe-3 ps-5 md:flex">
      {Icon && (
        <span aria-hidden className="tone-navy grid size-9 shrink-0 place-items-center rounded-xl text-white">
          <Icon size={21} />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-lg font-bold leading-tight tracking-tight text-ink">{slug ? t.nav.items[slug].label : 'ZANORA'}</p>
        <p className="truncate text-xs font-medium text-muted">{date(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>
      <button
        type="button"
        onClick={openSearch}
        aria-haspopup="dialog"
        className="ms-auto hidden min-w-64 items-center gap-2 rounded-full border border-line bg-bg-subtle px-4 py-2 text-sm text-muted transition-colors hover:border-blue/40 hover:text-ink lg:flex"
      >
        <Search size={19} aria-hidden />
        <span className="flex-1 text-start">{t.search.placeholder}</span>
        <kbd dir="ltr" className="rounded-md border border-line px-1.5 py-px font-sans text-2xs">Ctrl K</kbd>
      </button>
      <button type="button" onClick={openSearch} aria-haspopup="dialog" aria-label={t.search.title} className="ms-auto grid size-10 place-items-center rounded-[13px] border border-line bg-bg-subtle text-ink lg:hidden">
        <Search size={21} aria-hidden />
      </button>
      <LanguageMenu iconOnly className="!size-10 !rounded-[13px]" />
      <ModeButton />
      <Link
        prefetch
        href="/notifications"
        aria-label={unread ? fill(t.nav.labelUnread, { label: t.nav.items.notifications.label, n: unread }) : t.nav.items.notifications.label}
        className="relative grid size-10 place-items-center rounded-[13px] border border-line bg-bg-subtle text-ink transition-colors hover:border-blue/40"
      >
        <Bell size={21} aria-hidden />
        {unread > 0 && <span aria-hidden className="absolute end-2.5 top-2.5 size-2 rounded-full bg-spark ring-[3px] ring-surface-solid" />}
      </Link>
      <Link prefetch href="/settings" aria-label={t.nav.items.settings.label} title={name} className="rounded-full">
        <MyFace name={name} className="size-10 rounded-full bg-gradient-to-br from-fill-2 to-blue-fill text-sm shadow-sm" />
      </Link>
    </header>
  );
}

/** One tap between light and dark (the three-way choice with "Device" stays in the sidebar and in Settings). */
function ModeButton() {
  const { t } = useI18n();
  const { set } = useTheme();
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === 'dark');
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);
  return (
    <button
      type="button"
      onClick={() => set(dark ? 'light' : 'dark')}
      aria-label={t.nav.switchTheme}
      title={t.nav.switchTheme}
      className="grid size-10 place-items-center rounded-[13px] border border-line bg-bg-subtle text-ink transition-colors hover:border-blue/40"
    >
      <span key={dark ? 'd' : 'l'} className="app-pop">{dark ? <Sun size={21} aria-hidden /> : <Moon size={21} aria-hidden />}</span>
    </button>
  );
}
