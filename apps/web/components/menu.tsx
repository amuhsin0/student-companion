'use client';

import { MoreVertical, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const CloseMenu = createContext<() => void>(() => {});
/** Closes the menu an item is in. */
export const useMenuClose = () => useContext(CloseMenu);

const ITEMS = '[role^="menuitem"]:not([disabled])';

/**
 * A ⋮ button that opens a short list of actions. The list floats over the page, so no card cuts it off. It opens below the
 * button, or above it when there is no room (on phones, the navigation bar along the bottom counts as no room), and lines
 * up with the button's end edge in either writing direction. From the keyboard: the arrows move between items, Escape closes
 * it and goes back to the button. A tap anywhere else, scrolling or resizing the window closes it.
 */
export function Menu({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<CSSProperties | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = useCallback((back = true) => {
    setOpen(false);
    setAt(null);
    if (back) button.current?.focus({ preventScroll: true });
  }, []);

  // Once the list has a size: place it.
  useLayoutEffect(() => {
    if (!open || !button.current || !list.current) return;
    const b = button.current.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = list.current;
    const rtl = getComputedStyle(button.current).direction === 'rtl';
    const gap = 6;
    const edge = 8;
    const floor = window.innerHeight - (window.matchMedia('(min-width: 768px)').matches ? edge : 96);
    const below = b.bottom + gap + h <= floor || b.top - gap - h < edge;
    const left = Math.min(Math.max(rtl ? b.left : b.right - w, edge), window.innerWidth - edge - w);
    setAt({ top: Math.max(edge, below ? b.bottom + gap : b.top - gap - h), left });
  }, [open]);

  // Once it is placed, and so no longer hidden (a hidden item cannot take the keyboard): put the keyboard on its first item.
  useEffect(() => {
    if (open && at) list.current?.querySelector<HTMLElement>(ITEMS)?.focus({ preventScroll: true });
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
    const items = [...(list.current?.querySelectorAll<HTMLElement>(ITEMS) ?? [])];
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
    } else if (e.key === 'Tab') close(); // Back on the ⋮ button, so Tab goes on from there.
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : setOpen(true))}
        className={`grid size-8 place-items-center rounded-full transition-colors hover:bg-bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-blue/50 ${open ? 'bg-bg-subtle text-ink' : 'text-muted'} ${className}`}
      >
        <MoreVertical size={17} aria-hidden />
      </button>
      {open && createPortal(
        <div
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={keys}
          style={at ?? { top: 0, left: 0, visibility: 'hidden' }}
          className="fade-in fixed z-[60] min-w-48 max-w-[calc(100vw-1rem)] rounded-2xl border border-line bg-surface-solid p-1.5 shadow-[var(--shadow-md)]"
        >
          <CloseMenu.Provider value={close}>{children}</CloseMenu.Provider>
        </div>,
        document.body,
      )}
    </>
  );
}

/** One action in a menu. Closes the menu, then does it. */
export function MenuItem({ icon: Icon, children, onSelect, danger = false }: { icon: LucideIcon; children: ReactNode; onSelect: () => void; danger?: boolean }) {
  const close = useMenuClose();
  return (
    <button
      type="button"
      role="menuitem"
      onClick={() => { close(); onSelect(); }}
      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start text-sm font-medium outline-none transition-colors ${danger ? 'text-error hover:bg-error/10 focus-visible:bg-error/10' : 'text-ink hover:bg-bg-subtle focus-visible:bg-bg-subtle'}`}
    >
      <Icon size={16} aria-hidden className="shrink-0" />
      {children}
    </button>
  );
}

export function MenuSeparator() {
  return <div role="separator" className="mx-2 my-1 h-px bg-line" />;
}
