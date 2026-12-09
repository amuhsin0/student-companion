'use client';

import { Bot } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/auth';
import { messageOf } from '@/lib/planner';
import type { AiBudget } from '@/lib/tutor';

const fmt = (n: number) => n.toLocaleString();

/** University Admins: the AI Tutor's monthly allowance for their university, in model tokens. */
export function AiBudgetCard({ uni, name }: { uni: string; name: string }) {
  const [b, setB] = useState<AiBudget | null | undefined>(undefined);
  const [value, setValue] = useState('');
  const [state, setState] = useState<string | null>(null);
  useEffect(() => {
    api<AiBudget>('/university/ai-budget', { universityId: uni })
      .then((r) => {
        setB(r);
        setValue(r.monthlyTokens ? String(r.monthlyTokens) : '');
      })
      .catch(() => setB(null));
  }, [uni]);

  const save = async (monthlyTokens: number | null) => {
    setState('saving');
    try {
      const r = await api<AiBudget>('/university/ai-budget', { method: 'PUT', universityId: uni, body: JSON.stringify({ monthlyTokens }) });
      setB(r);
      setValue(r.monthlyTokens ? String(r.monthlyTokens) : '');
      setState('saved');
    } catch (e) {
      setState(messageOf(e));
    }
  };

  if (b === null) return null;
  const pct = b?.monthlyTokens ? Math.min(100, Math.round((b.usedThisMonth / b.monthlyTokens) * 100)) : null;

  return (
    <section id="ai-budget" className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <Bot size={17} className="mt-0.5 text-blue" aria-hidden />
        <div>
          <h2 className="font-semibold text-ink">AI Tutor allowance · {name}</h2>
          <p className="mt-0.5 text-xs text-muted">How much the whole university may use the AI Tutor each month, in model tokens (roughly ¾ of a word each). When it runs out, students can’t ask until the 1st. Admins are told at 80% and 100%.</p>
        </div>
      </div>
      <div className="space-y-3 p-4">
        {b === undefined ? (
          <p className="text-sm text-muted" role="status">Loading…</p>
        ) : (
          <>
            <div>
              <p className="text-sm text-ink">
                {fmt(b.usedThisMonth)} tokens used this month{b.monthlyTokens ? ` of ${fmt(b.monthlyTokens)}` : ' · no limit'}. Starts again on {new Date(b.resetsOn + 'T00:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' })}.
              </p>
              {pct !== null && (
                <div className="mt-2 h-2 max-w-sm overflow-hidden rounded-full bg-bg-subtle" role="progressbar" aria-label="Allowance used" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className={`h-full rounded-full ${pct >= 100 ? 'bg-error' : pct >= 80 ? 'bg-warning' : 'bg-blue'}`} style={{ width: `${pct}%` }} />
                </div>
              )}
            </div>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number(value.replace(/[\s,]/g, ''));
                if (!Number.isInteger(n) || n < 10_000) return setState('Enter a whole number of at least 10,000 tokens.');
                save(n);
              }}
            >
              <div>
                <label htmlFor="ai-budget-tokens" className="block text-sm text-ink">Monthly allowance (tokens)</label>
                <input id="ai-budget-tokens" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="No limit" className="input mt-1 w-48" />
              </div>
              <button disabled={state === 'saving'} className="btn-primary">Save</button>
              {b.monthlyTokens !== null && <button type="button" onClick={() => save(null)} disabled={state === 'saving'} className="btn-ghost px-3 py-1.5 text-sm">Remove limit</button>}
            </form>
            {state === 'saved' && <p className="text-xs text-success" role="status">Saved.</p>}
            {state && state !== 'saved' && state !== 'saving' && <p className="text-xs text-error" role="alert">{state}</p>}
          </>
        )}
      </div>
    </section>
  );
}
