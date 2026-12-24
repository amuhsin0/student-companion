import type { MetadataRoute } from 'next';

/** Makes the website installable: on Android, Chrome offers Install app, and the Android app (android/) is built from this. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'ZANORA',
    short_name: 'ZANORA',
    description: 'Plan your studies, and keep your courses, notes, photos, voice recordings and flashcards together.',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    // The colours at the top of the sky (--bg and --sky-top in globals.css), so opening the app runs straight into it.
    background_color: '#e6ecfd',
    theme_color: '#cfdbff',
    categories: ['education', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'My Planner', url: '/planner', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'My Courses', url: '/courses', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'Study Library', url: '/library', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
