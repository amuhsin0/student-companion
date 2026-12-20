import { TUTOR_ON } from './features';

// The app's screens, in the order the menus list them. Their names are in the messages (nav.items).
export type NavSlug = 'dashboard' | 'planner' | 'courses' | 'tutor' | 'library' | 'progress' | 'notifications' | 'settings';

export interface NavItem {
  slug: NavSlug;
  /** Shown in the phone's bottom bar (five items). */
  mobile?: boolean;
}

const ALL: NavItem[] = [
  { slug: 'dashboard', mobile: true },
  { slug: 'planner', mobile: true },
  { slug: 'courses', mobile: true },
  { slug: 'tutor', mobile: true },
  { slug: 'library', mobile: true },
  // The bottom bar has room for five.
  { slug: 'progress', mobile: !TUTOR_ON },
  { slug: 'notifications' },
  { slug: 'settings' },
];
export const NAV = ALL.filter((item) => item.slug !== 'tutor' || TUTOR_ON);
