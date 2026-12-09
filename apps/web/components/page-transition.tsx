'use client';

import { usePathname } from 'next/navigation';

/**
 * Replays the screen's entrance each time the tab changes: the page glides in, then its sections rise one after another
 * (.app-page in globals.css). Keyed on the path only, so typing or saving on a screen never restarts it.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <div key={path} className="app-page">
      {children}
    </div>
  );
}
