import type { MetadataRoute } from 'next';

const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '') || 'https://studentcompanion-app.vercel.app';

/** Search engines may list the public pages; the signed-in screens and the API are private to each student. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{
      userAgent: '*',
      allow: ['/', '/sign-in', '/privacy', '/terms'],
      disallow: ['/api/', '/dashboard', '/planner', '/courses', '/tutor', '/library', '/progress', '/notifications', '/settings'],
    }],
    sitemap: `${SITE}/sitemap.xml`,
  };
}
