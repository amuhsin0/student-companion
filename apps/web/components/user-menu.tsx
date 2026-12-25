'use client';

import { LogOut } from '@/components/icons';
import { useAuth } from './auth-provider';
import { useI18n } from './i18n-provider';
import { MyFace } from './my-face';

/** Who is signed in, at the foot of the sidebar, with a way to sign out. */
export function UserMenu() {
  const { t } = useI18n();
  const { user, signOut } = useAuth();
  const name = user.displayName ?? user.email;
  return (
    <div className="nav-user flex items-center gap-3 rounded-2xl border border-line bg-bg-subtle p-2.5">
      <span className="relative shrink-0">
        <MyFace name={name} className="size-9 rounded-full bg-gradient-to-br from-blue-fill to-fill-2 text-sm ring-2 ring-surface-solid" />
        <span aria-hidden className="absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full bg-success ring-2 ring-surface-solid" />
      </span>
      <div className="nav-label min-w-0 flex-1">
        <p dir="auto" className="truncate text-sm font-semibold text-ink">{name}</p>
        <p className="truncate text-xs text-muted" dir="ltr">{user.email}</p>
      </div>
      <button onClick={() => void signOut()} className="rounded-lg p-2 text-muted transition-colors hover:bg-error/10 hover:text-error" aria-label={t.account.signOut} title={t.account.signOut}>
        <LogOut size={19} aria-hidden className="rtl:-scale-x-100" />
      </button>
    </div>
  );
}
