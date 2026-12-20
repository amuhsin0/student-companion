'use client';

import { Download, Mic, MicOff, Pause, Play, RotateCcw, Square, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { clock, saveToDevice } from '@/lib/files';
import { getMe } from '@/lib/me';
import { discardRecording, dismissRefusal, elapsed, keptRecording, pauseRecording, recover, resumeRecording, retryRecording, stopRecording, useRecorder } from '@/lib/recorder';
import { useI18n } from './i18n-provider';

/**
 * The recorder's controls. They float over every screen while something is being recorded, so a student can write notes or
 * look at the plan meanwhile, and they offer back a recording the app was closed on.
 */
export function RecorderBar() {
  const { t, fill, err } = useI18n();
  const tr = t.recorder;
  const s = useRecorder();
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Only recordings made in this person's own spaces: the device may be shared.
    getMe<{ memberships: { university: { id: string } }[] }>().then((m) => recover(m.memberships.map((x) => x.university.id))).catch(() => {});
  }, []);
  const running = s.phase === 'recording' && s.since !== null;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [running]);

  if (s.phase === 'idle') return null;
  const ghost = 'inline-flex items-center justify-center gap-1.5 rounded-xl bg-bg-subtle px-3 py-2 text-sm font-semibold text-ink ring-1 ring-line transition-colors hover:ring-blue/40 disabled:opacity-60';
  const time = clock(elapsed(s) / 1000);

  return (
    <section aria-label={tr.label} className="glass-panel fade-in fixed inset-x-3 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-40 rounded-[24px] !bg-surface-solid p-4 shadow-2xl md:inset-x-auto md:bottom-6 md:end-6 md:w-[25rem]">
      {s.phase === 'refused' ? (
        <div className="flex items-start gap-3">
          <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-xl ${s.reason === 'full' ? 'bg-blue-pale text-blue' : 'bg-error/10 text-error'}`}>{s.reason === 'full' ? <Mic size={18} /> : <MicOff size={18} />}</span>
          <p role="alert" className="min-w-0 flex-1 text-sm text-ink">{tr.refused[s.reason]}</p>
          <button type="button" aria-label={t.common.close} onClick={dismissRefusal} className="rounded-lg p-1.5 text-muted hover:bg-bg-subtle hover:text-ink"><X size={16} aria-hidden /></button>
        </div>
      ) : s.phase === 'saving' ? (
        <div role="status">
          <p className="text-sm font-semibold text-ink">{tr.saving}</p>
          <p dir="auto" className="truncate text-xs text-muted">{s.target.title}</p>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-blue-fill transition-[width] duration-300" style={{ width: `${Math.max(6, s.progress * 100)}%` }} /></div>
        </div>
      ) : s.phase === 'kept' ? (
        <>
          <p className="text-sm font-semibold text-ink">{s.recovered ? tr.recovered : tr.notSaved}</p>
          <p dir="auto" className="truncate text-xs text-muted">{s.target.title}{t.common.dot}{time}</p>
          <p role="alert" className="mt-1 text-xs text-muted">{s.recovered ? tr.recoveredBody : fill(tr.notSavedBody, { reason: err(s.error) })}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={async () => { setBusy(true); await retryRecording(); setBusy(false); }} className="btn-primary"><RotateCcw size={15} aria-hidden />{s.recovered ? tr.saveIt : t.common.tryAgain}</button>
            <button type="button" onClick={() => { const k = keptRecording(); if (k) void saveToDevice(k.blob, `${k.title}${k.blob.type.includes('mp4') ? '.m4a' : k.blob.type.includes('ogg') ? '.ogg' : '.webm'}`); }} className={ghost}><Download size={15} aria-hidden />{t.files.saveToDevice}</button>
            <button type="button" aria-label={tr.discard} title={tr.discard} onClick={() => confirm(tr.discardConfirm) && void discardRecording()} className={`${ghost} hover:text-error`}><Trash2 size={15} aria-hidden /></button>
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span aria-hidden className={`relative grid size-10 shrink-0 place-items-center rounded-full text-white ${running ? 'bg-error-fill' : 'bg-muted'}`}>
              {running && <span className="absolute inset-0 rounded-full bg-error-fill opacity-40 motion-safe:animate-ping" />}
              <Mic size={18} className="relative" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink" role="status">{s.phase === 'starting' ? tr.starting : running ? tr.recording : tr.paused}</p>
              <p dir="auto" className="truncate text-xs text-muted">{s.target.place}</p>
            </div>
            <span role="timer" className="font-mono text-lg font-bold tabular-nums text-ink">{time}</span>
          </div>
          {s.phase === 'recording' && (
            <>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => void stopRecording()} className="btn-primary flex-1"><Square size={14} fill="currentColor" aria-hidden />{tr.stop}</button>
                <button type="button" onClick={running ? pauseRecording : resumeRecording} className={ghost}>{running ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />}{running ? tr.pause : tr.resume}</button>
                <button type="button" aria-label={tr.discard} title={tr.discard} onClick={() => confirm(tr.discardConfirm) && void discardRecording()} className={`${ghost} hover:text-error`}><Trash2 size={15} aria-hidden /></button>
              </div>
              <p className="mt-2 text-xs text-muted">{tr.keepOpen}</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
