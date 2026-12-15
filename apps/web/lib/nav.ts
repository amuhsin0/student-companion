// The app's screens, in the order the menus list them. Their names are in the messages (nav.items).
export type NavSlug = 'dashboard' | 'planner' | 'courses' | 'tutor' | 'library' | 'progress' | 'notifications' | 'settings';

export interface NavItem {
  slug: NavSlug;
  /** Shown in the phone's bottom bar (five items). */
  mobile?: boolean;
}

export const NAV: NavItem[] = [
  { slug: 'dashboard', mobile: true },
  { slug: 'planner', mobile: true },
  { slug: 'courses', mobile: true },
  { slug: 'tutor', mobile: true },
  { slug: 'library', mobile: true },
  { slug: 'progress' },
  { slug: 'notifications' },
  { slug: 'settings' },
];
