'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { refreshSession, signOut, type SessionUser } from '@/lib/auth';
import { flushChanges, forgetChanges, loadChanges, waitingChanges } from '@/lib/changes';
import { isLang } from '@/lib/i18n/config';
import { chosenLang, rememberLang, saveLangOnAccount } from '@/lib/i18n/choose';
import { forgetMe } from '@/lib/me';
import { isOffline, isOfflineError, onBackOnline, setOffline } from '@/lib/network';
import { forgetEverything, loadWaiting, rememberUser, savedUser, waitingFor } from '@/lib/offline-store';
import { forgetSearches } from '@/lib/search-state';
import { useI18n } from './i18n-provider';
import { MfaPrompt } from './mfa-prompt';
import { OfflineSupport } from './offline';
import { Splash } from './splash';

/** `force`: no question about files and changes still waiting to be uploaded (the account is being deleted). */
type SignOut = (opts?: { force?: boolean }) => Promise<void>;
const AuthContext = createContext<{ user: SessionUser; signOut: SignOut } | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth outside AuthProvider');
  return value;
}

/** How long the app waits for the server before opening with what this device saved. */
const PATIENCE_MS = 10_000;

/**
 * Shows the app only to a signed-in user; anyone else goes to the sign-in page and comes back afterwards. Without the
 * internet, the person last signed in on this device sees what it saved, until the connection is back.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  const router = useRouter();
  const path = usePathname();
  const { t, plural, lang } = useI18n();

  useEffect(() => {
    let live = true;
    let settled = false;
    let stopWaiting = () => {};
    const toSignIn = () => router.replace(`/sign-in?returnTo=${encodeURIComponent(path)}`);
    const signedIn = (u: SessionUser) => {
      void rememberUser(u);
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
    };
    /** Opens with what this device saved, and signs in properly once the connection is back. */
    const openOffline = () => {
      const saved = savedUser();
      if (!saved) return false;
      setOffline(true);
      setUser((u) => u ?? saved);
      stopWaiting();
      stopWaiting = onBackOnline(() => {
        refreshSession().then((u) => {
          if (!live) return;
          stopWaiting();
          if (u) signedIn(u);
          else toSignIn();
        }, () => { /* Still out of reach: the next time the connection is back. */ });
      });
      return true;
    };

    refreshSession().then((u) => {
      settled = true;
      if (!live) return;
      if (!u) return toSignIn();
      stopWaiting();
      signedIn(u);
    }, (e) => {
      settled = true;
      if (!live) return;
      if (!isOfflineError(e) || !openOffline()) toSignIn();
    });
    // A connection that is there but does not answer: open with what was saved meanwhile (the request goes on, and
    // replaces it when it is answered).
    const slow = window.setTimeout(() => { if (!settled && live) openOffline(); }, PATIENCE_MS);
    return () => {
      live = false;
      window.clearTimeout(slow);
      stopWaiting();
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
        signOut: async ({ force = false } = {}) => {
          await Promise.all([loadWaiting(), loadChanges()]);
          // Changes on their way go first, if that takes only a moment.
          if (waitingChanges(user.id).length && !force && !isOffline()) {
            await Promise.race([flushChanges(user.id, true), new Promise((done) => setTimeout(done, 5000))]);
          }
          const files = waitingFor(user.id).length;
          const changes = waitingChanges(user.id).length;
          if (files + changes && !force && !confirm(plural(changes ? t.offline.signOutChanges : t.offline.signOutWaiting, files + changes))) return;
          if (!(await signOut())) {
            alert(t.offline.signOutOffline);
            return;
          }
          // What this device kept for the person goes with them.
          await forgetChanges();
          await forgetEverything();
          forgetMe();
          forgetSearches();
          router.replace('/sign-in');
        },
      }}
    >
      {children}
      <MfaPrompt />
      <OfflineSupport user={user} />
    </AuthContext.Provider>
  );
}
