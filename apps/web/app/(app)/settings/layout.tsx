import { titleFor } from '@/lib/i18n/server';

export const generateMetadata = () => titleFor((t) => t.nav.items.settings.label);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
