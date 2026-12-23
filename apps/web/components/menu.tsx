'use client';

import { Check, MoreVertical, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const CloseMenu = createContext<(back?: boolean) => void>(() => {});
/** Closes the menu an item is in (and, unless told not to, puts the keyboard back on its button). */
export const useMenuClose = () => useContext(CloseMenu);

/** What can take the keyboard in a menu. */
export const MENU_ITEMS = '[role^="menuitem"]:not([disabled])';

/**
 * A button that opens a short list of actions: a round ⋮ unless given another icon, or a button with a word on it. The list
 * floats over the page, so no card cuts it off. It opens below the button, or above it when there is no room (on phones, the
 * navigation bar along the bottom counts as no room); when neither side has room for all of it, it goes where there is more
 * and scrolls. It lines up with the button's end edge in either writing direction, and moves if what is in it changes size
 * (such as a second page of choices). From the keyboard: the arrows move between items, Escape closes it and goes back to
 * the button. A tap anywhere else, scrolling the page or resizing the window closes it.
 */
export function Menu({ label, children, className = '', icon: Icon = MoreVertical, text, variant = 'plain', look, disabled = false }: {
  label: string;
  children: ReactNode;
  className?: string;
  icon?: LucideIcon;
  /** A word to show on the button beside its icon, such as "Add". Without one, the button is a round icon. */
  text?: string;
  /** "onImage": a dark round button that shows up on any photo. */
  variant?: 'plain' | 'onImage';
  /** The button's own look in place of the usual ones, such as an icon with its word under it in a bar of actions. */
  look?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const id = useId();

  const close = useCallback((back = true) => {
    setOpen(false);
    setAt(null);
    if (back) button.current?.focus({ preventScroll: true });
  }, []);

  // Once the list has a size, and again whenever its size changes: place it.
  useLayoutEffect(() => {
    if (!open || !list.current) return;
    const place = () => {
      const b = button.current?.getBoundingClientRect();
      const m = list.current;
      if (!b || !m) return;
      const gap = 6;
      const edge = 8;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      // All it holds, with its borders, even while it is cut short; never more than 70% of the screen or 30rem.
      const cap = Math.min(window.innerHeight * 0.7, 30 * rem);
      const whole = Math.min(m.scrollHeight + m.offsetHeight - m.clientHeight, cap);
      const floor = window.innerHeight - (window.matchMedia('(min-width: 768px)').matches ? edge : 96);
      const roomBelow = floor - b.bottom - gap;
      const roomAbove = b.top - gap - edge;
      // Below if it all fits there, else above if it all fits there, else on the side with more room, where it scrolls.
      const below = whole <= roomBelow || (whole > roomAbove && roomBelow >= roomAbove);
      const maxHeight = Math.floor(Math.min(cap, Math.max(120, below ? roomBelow : roomAbove)));
      const h = Math.min(whole, maxHeight);
      const w = m.offsetWidth;
      const rtl = getComputedStyle(m).direction === 'rtl';
      const left = Math.round(Math.min(Math.max(rtl ? b.left : b.right - w, edge), window.innerWidth - edge - w));
      const top = Math.round(Math.max(edge, below ? b.bottom + gap : b.top - gap - h));
      setAt((was) => (was && was.top === top && was.left === left && was.maxHeight === maxHeight ? was : { top, left, maxHeight }));
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(list.current);
    return () => watch.disconnect();
  }, [open]);

  // Once it is placed, and so no longer hidden (a hidden item cannot take the keyboard): put the keyboard on its first item.
  useEffect(() => {
    if (!open) {
      focused.current = false;
      return;
    }
    if (at && !focused.current) {
      focused.current = true;
      list.current?.querySelector<HTMLElement>(MENU_ITEMS)?.focus({ preventScroll: true });
    }
  }, [open, at]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!list.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    const moved = (e: Event) => { if (!list.current?.contains(e.target as Node)) close(false); };
    const resized = () => close(false);
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', resized);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', resized);
    };
  }, [open, close]);

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>(MENU_ITEMS) ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const rtl = list.current ? getComputedStyle(list.current).direction === 'rtl' : false;
    const go = (n: number) => {
      e.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'ArrowRight') go(i + (rtl ? -1 : 1));
    else if (e.key === 'ArrowLeft') go(i + (rtl ? 1 : -1));
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') close(); // Back on the button, so Tab goes on from there.
  };

  const looks = look ?? (text
    ? `btn-ghost px-3 py-2 text-sm font-semibold ${open ? 'border-blue/40 text-ink' : ''}`
    : variant === 'onImage'
      ? 'grid size-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-colors hover:bg-black/65'
      : `grid size-8 place-items-center rounded-full transition-colors hover:bg-bg-subtle hover:text-ink ${open ? 'bg-bg-subtle text-ink' : 'text-muted'}`);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={text ? undefined : label}
        title={text ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
        className={`${looks} outline-none focus-visible:ring-2 focus-visible:ring-blue/50 ${className}`}
      >
        <Icon size={text ? 16 : 17} aria-hidden />
        {text}
      </button>
      {open && createPortal(
        <div
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={keys}
          style={at ?? { top: 0, left: 0, visibility: 'hidden' }}
          className="fade-in fixed z-[60] max-h-[min(70vh,30rem)] min-w-52 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface-solid p-1.5 shadow-[var(--shadow-md)]"
        >
          <CloseMenu.Provider value={close}>{children}</CloseMenu.Provider>
        </div>,
        document.body,
      )}
    </>
  );
}

const itemLooks = 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start text-sm font-medium outline-none transition-colors disabled:opacity-50';

/** One action in a menu. Closes the menu, then does it; with `keep`, the menu stays open (to show more choices in it). */
export function MenuItem({ icon: Icon, iconClassName = '', children, onSelect, danger = false, keep = false, end, disabled }: {
  icon: LucideIcon;
  /** Such as `rtl:-scale-x-100`, for an arrow that points the other way in right-to-left writing. */
  iconClassName?: string;
  children: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  keep?: boolean;
  /** Shown at the end of the item, such as an arrow to more choices. */
  end?: ReactNode;
  disabled?: boolean;
}) {
  const close = useMenuClose();
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => { if (!keep) close(); onSelect(); }}
      className={`${itemLooks} ${danger ? 'text-error hover:bg-error/10 focus-visible:bg-error/10' : 'text-ink hover:bg-bg-subtle focus-visible:bg-bg-subtle'}`}
    >
      <Icon size={16} aria-hidden className={`shrink-0 ${iconClassName}`} />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {end}
    </button>
  );
}

/** One of several choices in a menu, ticked when it is the current one. Closes the menu. */
export function MenuChoice({ checked, children, lead, onSelect }: { checked: boolean; children: ReactNode; lead?: ReactNode; onSelect: () => void }) {
  const close = useMenuClose();
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      onClick={() => { close(); if (!checked) onSelect(); }}
      className={`${itemLooks} text-ink hover:bg-bg-subtle focus-visible:bg-bg-subtle`}
    >
      {lead}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {checked && <Check size={16} aria-hidden className="shrink-0 text-blue" />}
    </button>
  );
}

/** A small heading over a few items in a menu. */
export function MenuLabel({ children }: { children: ReactNode }) {
  return <div role="none" className="px-3 pb-1 pt-2 text-xs font-semibold text-muted">{children}</div>;
}

export function MenuSeparator() {
  return <div role="separator" className="mx-2 my-1 h-px bg-line" />;
}
