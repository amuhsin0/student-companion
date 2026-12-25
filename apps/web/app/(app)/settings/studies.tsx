'use client';

import { Check, Plus, University, X } from '@/components/icons';
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { PanelHead, Skeleton } from '@/components/ui';
import { api } from '@/lib/auth';
import { coursesApi, type Department } from '@/lib/courses';

/**
 * Settings › My studies: the university or school they go to, and the departments they study in. The departments are the ones
 * their own courses can be put under, so they belong to the personal study space (`space`, null for someone without one).
 */
export function Studies({ school, space, version, onSaved }: { school: string | null; space: string | null; version: number; onSaved: () => void }) {
  const { t, err } = useI18n();
  const ts = t.settings;
  const [name, setName] = useState(school ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | { error: string }>('idle');
  useEffect(() => setName(school ?? ''), [school]);
  const changed = name.trim() !== (school ?? '');
  return (
    <section className="card overflow-hidden">
      <PanelHead thing="set-studies" icon={University} tone="emerald" title={ts.studiesTitle} hint={ts.studiesHint} className="px-5 pt-5" />
      <div className="space-y-5 px-5 pb-5 pt-4">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setState('saving');
            try {
              await api('/me', { method: 'PATCH', body: JSON.stringify({ school: name.trim() || null }) });
              setState('saved');
              onSaved();
            } catch (e) {
              setState({ error: err(e) });
            }
          }}
        >
          <label htmlFor="school" className="block text-sm font-medium text-ink">{ts.school}</label>
          <div className="mt-1 flex gap-2">
            <input id="school" dir="auto" autoComplete="organization" maxLength={160} placeholder={ts.schoolPlaceholder} value={name} onChange={(e) => { setName(e.target.value); setState('idle'); }} className="input min-w-0 flex-1" />
            <button disabled={!changed || state === 'saving'} className="btn-primary">{state === 'saving' ? t.common.saving : t.common.save}</button>
          </div>
          {state === 'saved' && <p className="fade-in mt-1 inline-flex items-center gap-1 text-xs font-medium text-success" role="status"><Check size={16} aria-hidden />{t.common.saved}</p>}
          {typeof state === 'object' && <p className="mt-1 text-xs text-error" role="alert">{state.error}</p>}
        </form>
        {space && <Departments uni={space} version={version} />}
      </div>
    </section>
  );
}

/** `version` changes when a backup was put back, which can bring departments with it. */
function Departments({ uni, version }: { uni: string; version: number }) {
  const { t, err, fill } = useI18n();
  const ts = t.settings;
  const client = useMemo(() => coursesApi(uni), [uni]);
  const [list, setList] = useState<Department[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    client.departments().then(setList).catch((e) => { setList([]); setError(err(e)); });
  }, [client, err, version]);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setList(await client.departments());
    } catch (e) {
      setError(err(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label htmlFor="department" className="block text-sm font-medium text-ink">{ts.departments}</label>
      {list === null ? (
        <Skeleton className="mt-2 h-9" />
      ) : list.length ? (
        <ul className="mt-2 flex flex-wrap gap-2">
          {list.map((d) => (
            <li key={d.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-blue-pale py-1 pe-1 ps-3 text-sm font-medium text-ink">
              <span dir="auto" className="truncate">{d.name}</span>
              <button
                type="button"
                disabled={busy}
                aria-label={fill(ts.removeDepartment, { name: d.name })}
                onClick={() => confirm(fill(ts.removeDepartmentConfirm, { name: d.name })) && void run(() => client.removeDepartment(d.id))}
                className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-error/10 hover:text-error"
              >
                <X size={17} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-muted">{ts.noDepartments}</p>
      )}
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const added = name.trim();
          if (added) void run(async () => { await client.addDepartment(added); setName(''); });
        }}
      >
        <input id="department" dir="auto" maxLength={160} placeholder={ts.departmentPlaceholder} value={name} onChange={(e) => setName(e.target.value)} className="input min-w-0 flex-1" />
        <button disabled={busy || !name.trim()} className="btn-ghost"><Plus size={18} aria-hidden />{t.common.add}</button>
      </form>
      {error && <p className="mt-1 text-xs text-error" role="alert">{error}</p>}
    </div>
  );
}
