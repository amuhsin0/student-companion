'use client';

import { CircleCheck, MailX, TriangleAlert } from '@/components/icons';
import Link from 'next/link';
import { useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { API_URL } from '@/lib/auth';

type State = 'ask' | 'busy' | 'done' | 'bad' | 'failed';

export function StopEmails({ u, t: token }: { u: string; t: string }) {
  const { t } = useI18n();
  const tu = t.unsubscribe;
  const [state, setState] = useState<State>(u && token ? 'ask' : 'bad');

  const stop = async () => {
    setState('busy');
    try {
      const r = await fetch(`${API_URL}/email/unsubscribe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ u, t: token }) });
      setState(r.ok ? 'done' : r.status === 400 ? 'bad' : 'failed');
    } catch {
      setState('failed');
    }
  };

  const Icon = state === 'done' ? CircleCheck : state === 'bad' ? TriangleAlert : MailX;
  return (
    <main className="brand-panel relative grid min-h-dvh place-items-center overflow-hidden px-6 py-16 text-center">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.14] [background-image:radial-gradient(rgb(255_255_255)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(circle_at_center,black,transparent_75%)]" />
      <div className="welcome-rise relative max-w-md">
        <span className="mx-auto grid size-20 place-items-center rounded-3xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
          <Icon size={38} aria-hidden className="text-[#fde68a]" />
        </span>
        <div role="status" aria-live="polite">
          <h1 className="mt-8 text-2xl font-bold">{state === 'done' ? tu.doneTitle : state === 'bad' ? tu.badTitle : tu.title}</h1>
          <p className="mt-2 text-white/75">{state === 'done' ? tu.doneBody : state === 'bad' ? tu.badBody : tu.body}</p>
          {state === 'failed' && <p className="mt-3 text-sm font-medium text-[#fecaca]">{tu.failed}</p>}
        </div>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {(state === 'ask' || state === 'busy' || state === 'failed') && (
            <button onClick={stop} disabled={state === 'busy'} className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-navy shadow-lg transition-transform hover:-translate-y-0.5 disabled:opacity-70">
              {state === 'busy' ? tu.busy : tu.button}
            </button>
          )}
          <Link href="/settings" className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white ring-1 ring-white/30 transition-colors hover:bg-white/10">
            {tu.settings}
          </Link>
        </div>
      </div>
    </main>
  );
}
