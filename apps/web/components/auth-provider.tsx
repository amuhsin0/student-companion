'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { refreshSession, signOut, type SessionUser } from '@/lib/auth';
import { isLang } from '@/lib/i18n/config';
import { chosenLang, rememberLang, saveLangOnAccount } from '@/lib/i18n/choose';
import { forgetMe } from '@/lib/me';
import { useI18n } from './i18n-provider';
import { MfaPrompt } from './mfa-prompt';
import { Splash } from './splash';

const AuthContext = createContext<{ user: SessionUser; signOut: () => Promise<void> } | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth outside AuthProvider');
  return value;
}

/** Shows the app only to a signed-in user; anyone else goes to the sign-in page and comes back afterwards. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  const router = useRouter();
  const path = usePathname();
  const { lang } = useI18n();

  useEffect(() => {
    let live = true;
    refreshSession().then((u) => {
      if (!live) return;
      if (!u) {
        router.replace(`/sign-in?returnTo=${encodeURIComponent(path)}`);
        return;
      }
      // The language follows the person: one chosen on this device is saved on the account (for reminders and their
      // other devices); with none chosen here, the account's own is used, and failing that the one on screen is saved.
      const here = chosenLang();
      if (here) {
        if (u.locale !== here) void saveLangOnAccount(here);
      } else if (isLang(u.locale)) {
        rememberLang(u.locale);
        if (u.locale !== lang) {
          window.location.reload();
          return;
        }
      } else {
        void saveLangOnAccount(lang);
      }
      setUser(u);
    });
    return () => {
      live = false;
    };
    // Only on first load: later navigation keeps the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user) {
    return <Splash />;
  }
  return (
    <AuthContext.Provider
      value={{
        user,
        signOut: async () => {
          await signOut();
          forgetMe();
          router.replace('/sign-in');
        },
      }}
    >
      {children}
      <MfaPrompt />
    </AuthContext.Provider>
  );
}
