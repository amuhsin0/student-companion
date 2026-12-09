import type { MetadataRoute } from 'next';

/** Makes the website installable: on Android, Chrome offers Install app, and the Android app (android/) is built from this. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'AI Student Companion',
    short_name: 'Companion',
    description: 'Plan your studies, keep your notes and flashcards, and ask an AI tutor about your course materials.',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#1e40af',
    categories: ['education', 'productivity'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'My Planner', url: '/planner', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'AI Tutor', url: '/tutor', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
      { name: 'Study Library', url: '/library', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
