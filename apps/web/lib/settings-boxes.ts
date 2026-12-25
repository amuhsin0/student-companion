// The boxes of Settings, and which card is in which: the search, and links from elsewhere, open the right one.
export const BOXES = ['profile', 'security', 'notifications', 'look', 'language', 'alarm', 'widgets', 'data', 'about'] as const;
export type BoxId = (typeof BOXES)[number];

const HOME: Record<string, BoxId> = {
  'set-profile': 'profile', 'set-studies': 'profile', 'set-spaces': 'profile',
  'set-signIn': 'security', 'set-twoStep': 'security', 'set-reset': 'security', 'set-delete': 'security',
  'set-notifications': 'notifications', 'set-email': 'notifications', 'set-ai': 'data',
  'set-theme': 'look', 'set-accent': 'look', 'set-background': 'look', 'set-textSize': 'look', 'set-language': 'language', 'set-widget': 'widgets', 'set-storage': 'data', 'set-keepAll': 'data', 'set-backup': 'data', 'set-about': 'about',
};
export const boxOf = (thing: string | undefined): BoxId | null => (thing && HOME[thing]) || null;
export const isBox = (x: string | null): x is BoxId => (BOXES as readonly (string | null)[]).includes(x);
/** The address of a box: the phone's back button closes it again. */
export const boxHref = (box: BoxId) => `/settings?box=${box}`;
