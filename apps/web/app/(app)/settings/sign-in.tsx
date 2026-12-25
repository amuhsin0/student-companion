'use client';

import { Check, LogOut, MonitorSmartphone } from '@/components/icons';
import { useState, type ReactNode } from 'react';
import { useAuth } from '@/components/auth-provider';
import { useI18n } from '@/components/i18n-provider';
import { PanelHead } from '@/components/ui';
import { api } from '@/lib/auth';
import { rich } from '@/lib/i18n/rich';
import type { Me } from './profile';

/** Settings › Security: how they sign in, and signing out, here or everywhere. */
export function SignIn({ me }: { me: Me }) {
  const { t } = useI18n();
  const ts = t.settings;
  const { signOut } = useAuth();
  const [ending, setEnding] = useState(false);
  const methods: { on: boolean; label: string; about: ReactNode }[] = [
    { on: me.signIn.google, label: ts.google, about: me.signIn.google ? rich(ts.signsInAs, { email: <bdi>{me.user.email}</bdi> }) : ts.notLinked },
    ...(me.signIn.dev ? [{ on: true, label: ts.devSignIn, about: ts.devOnly }] : []),
  ];
  return (
    <section className="card overflow-hidden">
      <PanelHead thing="set-signIn" icon={MonitorSmartphone} tone="blue" title={ts.signIn} hint={ts.signInHint} className="px-5 pt-5" />
      <div className="px-5 pb-5 pt-4">
        <ul className="mb-4 space-y-2">
          {methods.map((m) => (
            <li key={m.label} className="flex items-start gap-3 text-sm">
              <span className={`grid size-6 shrink-0 place-items-center rounded-full ${m.on ? 'bg-success-fill text-white' : 'bg-bg-subtle text-muted'}`} aria-hidden>{m.on ? <Check size={16} /> : null}</span>
              <span className="min-w-0 pt-0.5">
                <span className="block font-semibold text-ink">{m.label}</span>
                <span className="block text-muted wrap-anywhere">{m.about}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void signOut()} className="btn-ghost"><LogOut size={18} aria-hidden className="rtl:-scale-x-100" />{t.account.signOut}</button>
          <button
            disabled={ending}
            onClick={async () => {
              if (!confirm(ts.signOutEverywhereConfirm)) return;
              setEnding(true);
              await api('/me/sign-out-everywhere', { method: 'POST' }).catch(() => {});
              await signOut();
              // Still here: offline, or kept to upload waiting files.
              setEnding(false);
            }}
            className="btn-ghost"
          >
            {ts.signOutEverywhere}
          </button>
        </div>
      </div>
    </section>
  );
}
