'use client';

import { LogOut } from 'lucide-react';
import { useAuth } from './auth-provider';

export function UserMenu() {
  const { user, signOut } = useAuth();
  return (
    <div className="mt-auto flex items-center gap-3 border-t border-line px-2 pt-4">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-blue-soft text-xs font-semibold text-navy">
        {(user.displayName ?? user.email).slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{user.displayName ?? user.email}</p>
        <p className="truncate text-xs text-muted">{user.email}</p>
      </div>
      <button onClick={() => void signOut()} className="rounded-lg p-2 text-muted hover:bg-bg-subtle hover:text-ink" aria-label="Sign out">
        <LogOut size={16} aria-hidden />
      </button>
    </div>
  );
}
