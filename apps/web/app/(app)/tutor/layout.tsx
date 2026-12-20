import { redirect } from 'next/navigation';
import { TUTOR_ON } from '@/lib/features';
import { titleFor } from '@/lib/i18n/server';

export const generateMetadata = () => titleFor((t) => t.nav.items.tutor.label);

export default function Layout({ children }: { children: React.ReactNode }) {
  if (!TUTOR_ON) redirect('/dashboard');
  return children;
}
