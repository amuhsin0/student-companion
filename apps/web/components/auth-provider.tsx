'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { refreshSession, signOut, type SessionUser } from '@/lib/auth';
import { MfaPrompt } from './mfa-prompt';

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

  useEffect(() => {
    let live = true;
    refreshSession().then((u) => {
      if (!live) return;
      if (u) setUser(u);
      else router.replace(`/sign-in?returnTo=${encodeURIComponent(path)}`);
    });
    return () => {
      live = false;
    };
    // Only on first load: later navigation keeps the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user) {
    return (
      <div className="grid min-h-dvh place-items-center text-sm text-muted" role="status">
        Loading…
      </div>
    );
  }
  return (
    <AuthContext.Provider
      value={{
        user,
        signOut: async () => {
          await signOut();
          router.replace('/sign-in');
        },
      }}
    >
      {children}
      <MfaPrompt />
    </AuthContext.Provider>
  );
}
