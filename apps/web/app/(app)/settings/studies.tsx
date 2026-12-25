'use client';

import { Plus, University, X } from '@/components/icons';
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { PanelHead, Skeleton } from '@/components/ui';
import { coursesApi, type Department } from '@/lib/courses';
import { Field, SaveRow, useSaving, type Me } from './profile';

/**
 * Settings › My studies: the university or school they go to, their college and year, and the departments they study in. The
 * departments are the ones their own courses can be put under, so they belong to the personal study space (`space`, null for
 * someone without one).
 */
export function Studies({ me, space, version, onSaved }: { me: Me; space: string | null; version: number; onSaved: () => void }) {
  const { t } = useI18n();
  const ts = t.settings;
  const { user } = me;
  const now = { school: user.school ?? '', college: user.college ?? '', year: user.studyYear ?? null };
  const [f, setF] = useState(now);
  // Put back from a backup, or changed on another device.
  useEffect(() => setF({ school: user.school ?? '', college: user.college ?? '', year: user.studyYear ?? null }), [user.school, user.college, user.studyYear]);
  const { state, save, touch } = useSaving(onSaved);
  const set = (change: Partial<typeof f>) => { setF((x) => ({ ...x, ...change })); touch(); };
  const changed = f.school.trim() !== now.school || f.college.trim() !== now.college || f.year !== now.year;
  return (
    <section className="card overflow-hidden">
      <PanelHead thing="set-studies" icon={University} tone="emerald" title={ts.studiesTitle} hint={ts.studiesHint} className="px-5 pt-5" />
      <div className="space-y-6 px-5 pb-5 pt-5">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ school: f.school.trim() || null, college: f.college.trim() || null, studyYear: f.year });
          }}
        >
          <Field id="school" label={ts.school}>
            <input id="school" dir="auto" autoComplete="organization" maxLength={160} placeholder={ts.schoolPlaceholder} value={f.school} onChange={(e) => set({ school: e.target.value })} className="input w-full" />
          </Field>
          <Field id="college" label={ts.college}>
            <input id="college" dir="auto" maxLength={160} placeholder={ts.collegePlaceholder} value={f.college} onChange={(e) => set({ college: e.target.value })} className="input w-full" />
          </Field>
          <div role="group" aria-labelledby="study-year">
            <p id="study-year" className="text-sm font-semibold text-ink">{ts.year}</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {ts.years.map((label, i) => {
                const on = f.year === i + 1;
                return (
                  <button
                    key={label} type="button" aria-pressed={on} onClick={() => set({ year: on ? null : i + 1 })}
                    className={`min-h-10 rounded-2xl border px-3.5 text-sm font-bold transition-all active:scale-95 ${on ? 'tone-emerald on-tone tone-shadow border-transparent text-white' : 'border-line bg-surface text-muted hover:border-blue/40 hover:text-ink'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <SaveRow state={state} changed={changed} />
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
    <div className="border-t border-line pt-5">
      <label htmlFor="department" className="block text-sm font-semibold text-ink">{ts.departments}</label>
      <p className="mt-0.5 text-xs text-muted">{ts.departmentsHint}</p>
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
