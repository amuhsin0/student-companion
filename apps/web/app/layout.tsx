import type { Metadata, Viewport } from 'next';
import { Figtree, JetBrains_Mono, Noto_Kufi_Arabic } from 'next/font/google';
import localFont from 'next/font/local';
import { ArabicMarks } from '@/components/arabic-marks';
import { ErrorWatch } from '@/components/error-watch';
import { I18nProvider } from '@/components/i18n-provider';
import { AppNote } from '@/components/app-note';
import { ServiceWorker } from '@/components/service-worker';
import { ScrollState } from '@/components/scroll-state';
import { Sky } from '@/components/sky';
import { LANG_INFO } from '@/lib/i18n/config';
import { MESSAGES } from '@/lib/i18n/messages';
import { getLang } from '@/lib/i18n/server';
import { THEME_SCRIPT } from '@/lib/theme';
import './globals.css';

const latin = Figtree({ subsets: ['latin'], variable: '--font-latin' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains' });
// Arabic and Kurdish (Sorani and Badini) letters: Speda, by Rabar Arkan Design, used in ZANORA with the designer's permission.
// The files are used exactly as supplied (no subsetting or changes). Speda only answers for Arabic-script characters, so
// Latin letters and digits on Arabic-script pages stay in Plus Jakarta Sans. Speda has no short-vowel marks (harakat),
// so the app's own text goes without them, and other text that has them is shown whole in Noto Kufi Arabic (see ArabicMarks).
const speda = localFont({
  src: [
    { path: './fonts/Speda.ttf', weight: '400', style: 'normal' },
    { path: './fonts/Speda-Bold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--font-speda',
  display: 'swap',
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0600-06FF, U+0750-077F, U+08A0-08FF, U+200C-200F, U+FB50-FDFF, U+FE70-FEFF' }],
});
const arabic = Noto_Kufi_Arabic({ subsets: ['arabic'], variable: '--font-arabic', adjustFontFallback: false });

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
    // As translate="no" below, for browsers that go by this.
    other: { google: 'notranslate' },
  };
}

/** The phone's status bar has the colour of the top of the sky (the theme code switches it for a chosen mode or colour theme). */
export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#cfdbff' }, { media: '(prefers-color-scheme: dark)', color: '#0d1536' }],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  const info = LANG_INFO[lang];
  return (
    // The theme script sets data-theme and a class before React loads, so React is told not to mind the difference.
    // The app speaks its own four languages: the browser's translation is not offered over it (and would break its screens).
    <html lang={info.html} dir={info.dir} translate="no" className={`${latin.variable} ${mono.variable} ${speda.variable} ${arabic.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <I18nProvider lang={lang} messages={MESSAGES[lang]}>
          <Sky />
          <ScrollState />
          {children}
          <ArabicMarks />
          <AppNote />
          <ServiceWorker />
          <ErrorWatch />
        </I18nProvider>
      </body>
    </html>
  );
}
