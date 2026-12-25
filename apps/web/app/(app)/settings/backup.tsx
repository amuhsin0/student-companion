'use client';

import { Archive, ArchiveRestore, Check, Download, ShieldCheck } from '@/components/icons';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { PanelHead } from '@/components/ui';
import { makeBackup, restoreBackup, type BackupStep, type Restored } from '@/lib/backup';
import { saveToDevice } from '@/lib/files';
import { rich } from '@/lib/i18n/rich';
import { fileSize } from '@/lib/tutor';

type Done = { made: { blob: Blob; name: string } } | { restored: Restored };

/** Settings › Backup and restore: one file with everything, to keep anywhere, that this app can read back in. */
export function BackupCard({ uni, email, onRestored }: { uni: string; email: string; onRestored: () => void }) {
  const { t, err, fill, plural, list } = useI18n();
  const ts = t.settings;
  const [doing, setDoing] = useState<'make' | 'restore' | null>(null);
  const [step, setStep] = useState<BackupStep>({ phase: 'data' });
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  // Closing the page stops it, so the browser asks first.
  useEffect(() => {
    if (!doing) return;
    const onLeave = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [doing]);

  const run = async (what: 'make' | 'restore', work: () => Promise<Done>) => {
    setDoing(what);
    setStep({ phase: 'data' });
    setDone(null);
    setError(null);
    // A phone that turns its screen off would stop halfway.
    const awake = await navigator.wakeLock?.request('screen').catch(() => null);
    try {
      setDone(await work());
    } catch (e) {
      setError(err(e));
    } finally {
      setDoing(null);
      void awake?.release().catch(() => {});
    }
  };
  const make = () => run('make', async () => {
    const made = await makeBackup(uni, setStep);
    await saveToDevice(made.blob, made.name);
    return { made };
  });
  const restore = (file: File) => run('restore', async () => {
    const restored = await restoreBackup(uni, file, setStep);
    onRestored();
    return { restored };
  });
  const what = (r: Restored) =>
    list((['courses', 'notes', 'flashcards', 'quizzes', 'mistakes', 'files'] as const).filter((k) => r[k]).map((k) => plural(ts.backupCounts[k], r[k])));

  return (
    <section className="card overflow-hidden">
      <PanelHead thing="set-backup" icon={Archive} tone="blue" title={ts.backupTitle} className="px-5 pt-5" />
      <div className="space-y-4 px-5 pb-5 pt-4">
        <p className="flex items-start gap-2.5 rounded-2xl bg-success/10 p-3 text-sm text-ink">
          <ShieldCheck size={21} aria-hidden className="mt-0.5 shrink-0 text-success" />
          <span className="min-w-0">{rich(ts.backupAccount, { email: <bdi className="font-medium">{email}</bdi> })}</span>
        </p>
        <div>
          <button type="button" disabled={!!doing} onClick={() => void make()} className="btn-primary"><Download size={18} aria-hidden />{ts.backupMake}</button>
          <p className="mt-1.5 text-xs text-muted">{ts.backupMakeAbout}</p>
        </div>
        <div>
          {/* No list of file types: phones do not know this one, and would grey the backup out. */}
          <input ref={picker} type="file" aria-label={ts.backupRestore} className="sr-only" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f); }} />
          <button type="button" disabled={!!doing} onClick={() => picker.current?.click()} className="btn-ghost px-3 py-2"><ArchiveRestore size={18} aria-hidden />{ts.backupRestore}</button>
          <p className="mt-1.5 text-xs text-muted">{ts.backupRestoreAbout}</p>
        </div>

        {doing && (
          <div role="status" className="rounded-2xl border border-line bg-bg-subtle p-3">
            <p className="text-sm font-medium text-ink">
              {step.phase === 'files' ? fill(ts.backupFiles, { n: step.n, total: step.total }) : doing === 'make' ? ts.backupCollecting : ts.backupReading}
            </p>
            <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
              <div className={`h-full rounded-full bg-blue-fill transition-[width] duration-300 ${step.phase === 'data' ? 'animate-pulse' : ''}`} style={{ width: step.phase === 'files' ? `${Math.max(8, (step.n / step.total) * 100)}%` : '8%' }} />
            </div>
            <p className="mt-2 text-xs text-muted">{ts.backupKeepOpen}</p>
          </div>
        )}
        {done && 'made' in done && (
          <div role="status" className="fade-in space-y-2">
            <p className="flex items-start gap-1.5 text-sm text-ink"><Check size={19} aria-hidden className="mt-0.5 shrink-0 text-success" /><span>{rich(ts.backupDone, { name: <bdi dir="ltr" className="break-all font-medium">{done.made.name}</bdi>, size: fileSize(done.made.blob.size) })}</span></p>
            <button type="button" onClick={() => void saveToDevice(done.made.blob, done.made.name)} className="btn-ghost text-xs"><Download size={16} aria-hidden />{t.files.saveToDevice}</button>
          </div>
        )}
        {done && 'restored' in done && (
          <div role="status" className="fade-in space-y-1 text-sm text-ink">
            <p className="flex items-start gap-1.5"><Check size={19} aria-hidden className="mt-0.5 shrink-0 text-success" /><span>{what(done.restored) ? fill(ts.backupRestored, { what: what(done.restored) }) : done.restored.missed ? null : ts.backupNothing}</span></p>
            {done.restored.missed > 0 && <p className="text-warning">{fill(ts.backupMissed, { n: done.restored.missed, reason: err(done.restored.reason) })}</p>}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
      </div>
    </section>
  );
}
