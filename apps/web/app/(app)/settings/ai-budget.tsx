'use client';

import { Bot } from 'lucide-react';
import { IconTile } from '@/components/ui';
import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { api } from '@/lib/auth';
import { latinDigits } from '@/lib/i18n/format';
import type { AiBudget } from '@/lib/tutor';

/** University Admins: the AI Tutor's monthly allowance for their university, in model tokens. */
export function AiBudgetCard({ uni, name }: { uni: string; name: string }) {
  const { t, fill, day, num, err } = useI18n();
  const ts = t.settings;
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
      setState(err(e));
    }
  };

  if (b === null) return null;
  const pct = b?.monthlyTokens ? Math.min(100, Math.round((b.usedThisMonth / b.monthlyTokens) * 100)) : null;

  return (
    <section id="ai-budget" className="overflow-hidden card">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3">
        <IconTile icon={Bot} tone="violet" size="sm" />
        <div>
          <h2 className="font-semibold text-ink">{fill(ts.budgetTitle, { name })}</h2>
          <p className="mt-0.5 text-xs text-muted">{ts.budgetHint}</p>
        </div>
      </div>
      <div className="space-y-3 p-4">
        {b === undefined ? (
          <p className="text-sm text-muted" role="status">{t.common.loading}</p>
        ) : (
          <>
            <div>
              <p className="text-sm text-ink">
                {fill(b.monthlyTokens ? ts.budgetUsed : ts.budgetUsedNoLimit, {
                  used: num(b.usedThisMonth),
                  limit: b.monthlyTokens ? num(b.monthlyTokens) : '',
                  date: day(b.resetsOn, { day: 'numeric', month: 'long' }),
                })}
              </p>
              {pct !== null && (
                <div className="mt-2 h-2 max-w-sm overflow-hidden rounded-full bg-bg-subtle" role="progressbar" aria-label={ts.budgetUsedAria} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className={`h-full rounded-full ${pct >= 100 ? 'bg-error' : pct >= 80 ? 'bg-warning' : 'bg-blue'}`} style={{ width: `${pct}%` }} />
                </div>
              )}
            </div>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number(latinDigits(value).replace(/[\s,٬]/g, ''));
                if (!Number.isInteger(n) || n < 10_000) return setState(ts.budgetInvalid);
                save(n);
              }}
            >
              <div>
                <label htmlFor="ai-budget-tokens" className="block text-sm text-ink">{ts.budgetLabel}</label>
                <input id="ai-budget-tokens" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder={ts.noLimit} className="input mt-1 w-48" />
              </div>
              <button disabled={state === 'saving'} className="btn-primary">{t.common.save}</button>
              {b.monthlyTokens !== null && <button type="button" onClick={() => save(null)} disabled={state === 'saving'} className="btn-ghost px-3 py-1.5 text-sm">{ts.removeLimit}</button>}
            </form>
            {state === 'saved' && <p className="text-xs text-success" role="status">{t.common.saved}</p>}
            {state && state !== 'saved' && state !== 'saving' && <p className="text-xs text-error" role="alert">{state}</p>}
          </>
        )}
      </div>
    </section>
  );
}
