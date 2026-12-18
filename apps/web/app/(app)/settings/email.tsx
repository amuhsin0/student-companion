'use client';

import { Mail } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { IconTile } from '@/components/ui';
import { api } from '@/lib/auth';
import { rich } from '@/lib/i18n/rich';
import { getMe } from '@/lib/me';

/** Settings › Daily email: one summary a day of unread notifications, to the address they sign in with. Which kinds follows the Notifications card. */
export function EmailCard({ email, on: initial }: { email: string; on: boolean }) {
  const { t, err } = useI18n();
  const ts = t.settings;
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    const next = !on;
    setOn(next);
    setBusy(true);
    setError(null);
    try {
      const saved = await api<{ emailDigest: boolean }>('/me', { method: 'PATCH', body: JSON.stringify({ emailDigest: next }) });
      setOn(saved.emailDigest);
      void getMe(true).catch(() => {});
    } catch (e) {
      setOn(!next);
      setError(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="overflow-hidden card">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <IconTile icon={Mail} tone="amber" size="sm" />
        <div>
          <h2 className="font-semibold text-ink">{ts.emailTitle}</h2>
          <p className="mt-0.5 text-xs text-muted">{ts.emailHint}</p>
        </div>
      </div>
      <div className="space-y-3 p-4">
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 break-words text-sm text-ink">
            {on ? rich(ts.emailOn, { email: <bdi className="font-medium">{email}</bdi> }) : ts.emailOff}
          </p>
          <button
            role="switch"
            aria-checked={on}
            aria-label={ts.emailTitle}
            disabled={busy}
            onClick={toggle}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 disabled:opacity-60 ${on ? 'bg-blue-fill' : 'bg-line'}`}
          >
            <span className={`absolute start-0.5 top-0.5 size-5 rounded-full bg-white shadow-md transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.4,0.64,1)] ${on ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
        {error && <p className="text-xs text-error" role="alert">{error}</p>}
      </div>
    </section>
  );
}
