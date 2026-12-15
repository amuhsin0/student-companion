import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { ServiceWorker } from '@/components/service-worker';
import { THEME_SCRIPT } from '@/lib/theme';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains' });

const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '') || 'https://studentcompanion-app.vercel.app';
const DESCRIPTION = 'ZANORA plans your studying, keeps your notes and flashcards, and answers your questions from your own course materials.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'ZANORA · Study smarter, one week at a time', template: '%s · ZANORA' },
  description: DESCRIPTION,
  applicationName: 'ZANORA',
  appleWebApp: { capable: true, title: 'ZANORA', statusBarStyle: 'default' },
  openGraph: { type: 'website', siteName: 'ZANORA', title: 'ZANORA · Study smarter, one week at a time', description: DESCRIPTION, url: '/' },
  twitter: { card: 'summary_large_image', title: 'ZANORA · Study smarter, one week at a time', description: DESCRIPTION },
  // Proves to Google Search Console that we own the site, which Google's sign-in brand check needs. Keep it.
  verification: { google: 'Poq3QB0KCosXrtklPMmIjpe3YHN_RgFQlF3y_wW2jZU' },
};

/** The phone's status bar matches the app's blue (the theme script switches it for dark mode). */
export const viewport: Viewport = { themeColor: '#1e40af' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme script sets data-theme and a class before React loads, so React is told not to mind the difference.
    <html lang="en" className={`${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
