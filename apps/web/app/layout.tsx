import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { ServiceWorker } from '@/components/service-worker';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains' });

export const metadata: Metadata = {
  title: { default: 'AI Student Companion', template: '%s · AI Student Companion' },
  description: 'Plan, study and get help with your courses.',
  applicationName: 'AI Student Companion',
  appleWebApp: { capable: true, title: 'Companion', statusBarStyle: 'default' },
};

/** The phone's status bar matches the app's blue. */
export const viewport: Viewport = { themeColor: '#1e40af' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body className="font-sans antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
