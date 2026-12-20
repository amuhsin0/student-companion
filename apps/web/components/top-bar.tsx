'use client';

import { Bell, CornerDownLeft, Moon, Search, Sun, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { NAV, type NavSlug } from '@/lib/nav';
import { useUnread } from '@/lib/notifications';
import { useTheme } from '@/lib/theme';
import { useAuth } from './auth-provider';
import { useI18n } from './i18n-provider';
import { LanguageMenu } from './language-switcher';
import { NAV_ICONS } from './nav';

function useSlug(): NavSlug | undefined {
  const path = usePathname();
  return NAV.find((i) => path === `/${i.slug}` || path.startsWith(`/${i.slug}/`))?.slug;
}

/**
 * Computers only: a bar of glass above every signed-in screen. The screen's name and today's date, a search that jumps to
 * any screen (also Ctrl K or ⌘K), the language, light or dark, notifications and the account.
 */
export function DesktopTopBar() {
  const { t, fill, date } = useI18n();
  const { user } = useAuth();
  const slug = useSlug();
  const unread = useUnread();
  const [open, setOpen] = useState(false);
  const name = user.displayName ?? user.email;
  const Icon = slug ? NAV_ICONS[slug] : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="glass-panel mb-6 hidden items-center gap-3 rounded-[22px] py-2.5 pe-3 ps-5 md:flex">
      {Icon && (
        <span aria-hidden className="tone-navy grid size-9 shrink-0 place-items-center rounded-xl text-white">
          <Icon size={18} />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-[17px] font-bold leading-tight tracking-tight text-ink">{slug ? t.nav.items[slug].label : 'ZANORA'}</p>
        <p className="truncate text-xs font-medium text-muted">{date(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="ms-auto hidden min-w-64 items-center gap-2 rounded-full border border-line bg-bg-subtle px-4 py-2 text-sm text-muted transition-colors hover:border-blue/40 hover:text-ink lg:flex"
      >
        <Search size={16} aria-hidden />
        <span className="flex-1 text-start">{t.nav.searchPlaceholder}</span>
        <kbd dir="ltr" className="rounded-md border border-line px-1.5 py-px font-sans text-[11px]">Ctrl K</kbd>
      </button>
      <button type="button" onClick={() => setOpen(true)} aria-label={t.nav.searchLabel} className="ms-auto grid size-10 place-items-center rounded-[13px] border border-line bg-bg-subtle text-ink lg:hidden">
        <Search size={18} aria-hidden />
      </button>
      <LanguageMenu iconOnly className="!size-10 !rounded-[13px]" />
      <ModeButton />
      <Link
        href="/notifications"
        aria-label={unread ? fill(t.nav.labelUnread, { label: t.nav.items.notifications.label, n: unread }) : t.nav.items.notifications.label}
        className="relative grid size-10 place-items-center rounded-[13px] border border-line bg-bg-subtle text-ink transition-colors hover:border-blue/40"
      >
        <Bell size={18} aria-hidden />
        {unread > 0 && <span aria-hidden className="absolute end-2.5 top-2.5 size-2 rounded-full bg-spark ring-[3px] ring-surface-solid" />}
      </Link>
      <Link href="/settings" aria-label={t.nav.items.settings.label} title={name} className="grid size-10 place-items-center rounded-full bg-gradient-to-br from-fill-2 to-blue-fill text-sm font-bold text-white shadow-sm">
        {name.slice(0, 1).toUpperCase()}
      </Link>
      {open && <CommandMenu onClose={() => setOpen(false)} />}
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
      <span key={dark ? 'd' : 'l'} className="app-pop">{dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}</span>
    </button>
  );
}

/** A search box over the screen that jumps to any page: type, move with the arrow keys, Enter to go, Escape to close. */
function CommandMenu({ onClose }: { onClose: () => void }) {
  const { t, fill } = useI18n();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return NAV.filter((i) => {
      if (!needle) return true;
      const label = t.nav.items[i.slug].label.toLowerCase();
      return label.includes(needle) || i.slug.includes(needle);
    });
  }, [q, t]);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => setAt(0), [q]);
  const go = (slug: NavSlug) => {
    onClose();
    router.push(`/${slug}`);
  };
  return (
    <div className="fade-in fixed inset-0 z-50 flex items-start justify-center bg-[#060914]/35 px-4 pt-[14vh] backdrop-blur-[3px]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.nav.searchLabel}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(items.length - 1, a + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
          else if (e.key === 'Enter' && items[at]) { e.preventDefault(); go(items[at].slug); }
        }}
        className="msg-in w-full max-w-lg overflow-hidden rounded-3xl border border-line bg-surface-solid shadow-[var(--shadow-md)]"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} aria-hidden className="shrink-0 text-muted" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.nav.searchPlaceholder}
            aria-label={t.nav.searchLabel}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            aria-activedescendant={items[at] ? `command-${items[at].slug}` : undefined}
            className="h-14 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-muted focus-visible:outline-none"
          />
          <button type="button" onClick={onClose} aria-label={t.nav.closeSearch} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-bg-subtle hover:text-ink">
            <X size={16} aria-hidden />
          </button>
        </div>
        <ul id="command-list" role="listbox" className="max-h-80 overflow-y-auto p-2">
          {items.map((i, n) => {
            const Icon = NAV_ICONS[i.slug];
            const on = n === at;
            return (
              <li key={i.slug} id={`command-${i.slug}`} role="option" aria-selected={on}>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseEnter={() => setAt(n)}
                  onClick={() => go(i.slug)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-start text-sm font-medium transition-colors ${on ? 'bg-blue-pale text-ink' : 'text-muted'}`}
                >
                  <span aria-hidden className={`grid size-8 place-items-center rounded-xl ${on ? 'tone-navy text-white' : 'bg-bg-subtle'}`}><Icon size={16} /></span>
                  <span className="flex-1">{t.nav.items[i.slug].label}</span>
                  {on && <CornerDownLeft size={14} aria-hidden className="text-muted rtl:-scale-x-100" />}
                </button>
              </li>
            );
          })}
          {!items.length && <li className="px-3 py-6 text-center text-sm text-muted">{fill(t.nav.noMatch, { q: q.trim() })}</li>}
        </ul>
      </div>
    </div>
  );
}
