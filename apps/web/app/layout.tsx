import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Noto_Sans_Arabic } from 'next/font/google';
import { I18nProvider } from '@/components/i18n-provider';
import { ServiceWorker } from '@/components/service-worker';
import { LANG_INFO } from '@/lib/i18n/config';
import { MESSAGES } from '@/lib/i18n/messages';
import { getLang } from '@/lib/i18n/server';
import { THEME_SCRIPT } from '@/lib/theme';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains' });
// Arabic and Kurdish letters. No look-alike fallback face, so Latin letters and digits on Arabic-script pages stay in Inter.
const arabic = Noto_Sans_Arabic({ subsets: ['arabic'], variable: '--font-arabic', adjustFontFallback: false });

const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '') || 'https://studentcompanion-app.vercel.app';

export async function generateMetadata(): Promise<Metadata> {
  const { title, description } = MESSAGES[await getLang()].meta;
  return {
    metadataBase: new URL(SITE),
    title: { default: title, template: '%s · ZANORA' },
    description,
    applicationName: 'ZANORA',
    appleWebApp: { capable: true, title: 'ZANORA', statusBarStyle: 'default' },
    openGraph: { type: 'website', siteName: 'ZANORA', title, description, url: '/' },
    twitter: { card: 'summary_large_image', title, description },
    // Proves to Google Search Console that we own the site, which Google's sign-in brand check needs. Keep it.
    verification: { google: 'Poq3QB0KCosXrtklPMmIjpe3YHN_RgFQlF3y_wW2jZU' },
  };
}

/** The phone's status bar matches the app's blue (the theme script switches it for dark mode). */
export const viewport: Viewport = { themeColor: '#1e40af' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  const info = LANG_INFO[lang];
  return (
    // The theme script sets data-theme and a class before React loads, so React is told not to mind the difference.
    <html lang={info.html} dir={info.dir} className={`${inter.variable} ${mono.variable} ${arabic.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <I18nProvider lang={lang} messages={MESSAGES[lang]}>
          {children}
          <ServiceWorker />
        </I18nProvider>
      </body>
    </html>
  );
}
