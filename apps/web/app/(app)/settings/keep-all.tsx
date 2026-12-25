'use client';

import { Check, CloudDownload, Download, RefreshCw, Trash2, TriangleAlert } from '@/components/icons';
import { useId } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { prepareReader } from '@/components/reader';
import { PanelHead } from '@/components/ui';
import { keepEverything, keepingAll, keptShare, stopKeeping, useKeepAll } from '@/lib/keep-all';
import { useOffline } from '@/lib/network';
import { allKept, dropKept, useKeptTotals } from '@/lib/offline-store';
import { fileSize } from '@/lib/tutor';

/** Settings › Everything offline: puts all of a person's study space on this device. The work is in lib/keep-all.ts and goes on when this is left. */
export function KeepAllCard({ uni }: { uni: string }) {
  const { t, fill, plural, date, err } = useI18n();
  const tk = t.keepAll;
  const offline = useOffline();
  const s = useKeepAll();
  const { files, size } = useKeptTotals();
  const checked = allKept()?.at ?? null;
  const going = keepingAll(s);
  const waiting = going && 'waiting' in s && s.waiting;
  const complete = !going && s.phase !== 'failed' && !(s.phase === 'done' && s.missed) && !!checked;

  const share = complete ? 1 : keptShare(s);

  const start = () => {
    void keepEverything(uni);
    // The reader too, so that a PDF never opened before opens offline.
    prepareReader();
  };
  const again = s.phase === 'failed' || (s.phase === 'done' && s.missed > 0);

  return (
    <section className="card h-fit min-w-0 overflow-hidden" aria-label={tk.title}>
      <PanelHead thing="set-keepAll" icon={CloudDownload} tone="indigo" title={tk.title} hint={tk.about} className="px-5 pt-5" />
      <div className="space-y-4 px-5 pb-5 pt-4">
        <div className="color-block tone-indigo flex min-h-[10.5rem] items-center gap-3 overflow-hidden p-4">
          <FillingPhone share={share} going={going && !waiting} done={complete} />
          <div className="min-w-0 flex-1">
            {going ? (
              <>
                <p aria-hidden className="text-4xl font-extrabold leading-none tabular-nums">{Math.floor(share * 100)}%</p>
                <p className="mt-2 text-sm font-bold">{s.phase === 'keeping' ? fill(tk.files, { done: s.done, total: s.total }) : tk.looking}</p>
                {s.phase === 'keeping' && <p className="text-sm">{fill(tk.size, { done: fileSize(s.bytes), total: fileSize(s.size) })}</p>}
                <button type="button" onClick={stopKeeping} className="glass-btn mt-3 rounded-xl px-4 py-2 text-sm font-bold text-white">{tk.stop}</button>
              </>
            ) : (
              <>
                <p className="text-lg font-extrabold leading-snug">{complete ? tk.done : files ? plural(tk.here, files, { size: fileSize(size) }) : tk.none}</p>
                {complete && <p className="mt-1 text-sm">{plural(tk.here, files, { size: fileSize(size) })}</p>}
                {complete && <p className="mt-1 text-xs">{fill(tk.checked, { date: date(checked, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) })}</p>}
              </>
            )}
          </div>
        </div>
        {going && <div role="progressbar" aria-label={tk.title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(share * 100)} className="sr-only" />}

        {waiting && <p role="status" className="fade-in flex items-start gap-2 text-sm font-semibold text-ink"><RefreshCw size={18} aria-hidden className="mt-0.5 shrink-0 text-warning" /><span>{tk.waiting}</span></p>}
        {s.phase === 'done' && s.missed > 0 && <Trouble text={plural(tk.missed, s.missed)} />}
        {s.phase === 'failed' && <Trouble text={s.need === undefined ? err(s.error) : s.need ? fill(tk.room, { size: fileSize(s.need) }) : tk.full} />}
        {s.phase === 'done' && !s.missed && <p role="status" className="sr-only">{tk.done}</p>}

        {going ? <p className="text-xs text-muted">{tk.keepOpen}</p> : (
          <div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={offline} onClick={start} className={complete ? 'btn-ghost' : 'btn-primary'}>
                {complete ? <RefreshCw size={18} aria-hidden /> : <Download size={18} aria-hidden />}{complete ? tk.again : again ? tk.goOn : tk.start}
              </button>
              {files > 0 && (
                <button type="button" disabled={offline} onClick={() => { if (confirm(tk.removeConfirm)) { stopKeeping(); void dropKept(); } }} className="btn-ghost text-error">
                  <Trash2 size={18} aria-hidden />{tk.remove}
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-muted">{offline ? tk.offline : tk.wifi}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function Trouble({ text }: { text: string }) {
  return <p role="alert" className="fade-in flex items-start gap-2 text-sm text-ink"><TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-warning" /><span>{text}</span></p>;
}

/** A phone that fills up while sheets fall into it from a cloud. How it all moves is in globals.css (.fill-…). */
function FillingPhone({ share, going, done }: { share: number; going: boolean; done: boolean }) {
  const id = 'fill' + useId().replace(/[^a-z0-9]/gi, '');
  return (
    <svg viewBox="0 0 110 132" aria-hidden data-going={going || undefined} data-done={done || undefined} className="fill-phone h-[8.5rem] w-[7.1rem] shrink-0">
      <defs>
        <clipPath id={id}><rect x="33" y="57" width="44" height="68" rx="7" /></clipPath>
      </defs>
      {[['#ffc92e', 40], ['#7dd3fc', 52], ['#f9a8d4', 62], ['#86efac', 46]].map(([color, x], i) => (
        <g key={i} className="fill-sheet" style={{ animationDelay: `${i * -0.55}s` }}>
          <rect x={x} y="26" width="12" height="15" rx="2.5" fill={color as string} />
          <path d={`M${Number(x) + 3} 31h6M${Number(x) + 3} 34.5h6M${Number(x) + 3} 38h3.5`} stroke="#1e1b6b" strokeOpacity=".55" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      ))}
      <path className="fill-cloud" d="M33 38a13 13 0 0 1-1-26 19 19 0 0 1 35.5-3A14.6 14.6 0 0 1 72 38Z" transform="translate(3 0)" fill="#fff" />
      <rect x="29.5" y="53.5" width="51" height="75" rx="11" fill="#0d1030" />
      <g clipPath={`url(#${id})`}>
        <rect x="33" y="57" width="44" height="68" fill="#2b2a72" />
        <g className="fill-level" style={{ transform: `translateY(${(1 - share) * 72}px)` }}>
          <path className="fill-wave" d="M-11 58q11-6 22 0t22 0 22 0 22 0 22 0 22 0V130H-11Z" fill="#ffab1f" opacity=".55" />
          <path className="fill-wave fill-wave-2" d="M-33 60q11-6 22 0t22 0 22 0 22 0 22 0 22 0 22 0V130H-33Z" fill="#ffc92e" />
        </g>
      </g>
      <rect x="30.5" y="54.5" width="49" height="73" rx="10" fill="none" stroke="#fff" strokeOpacity=".9" strokeWidth="2.6" />
      <path d="M50 60.5h10" stroke="#fff" strokeOpacity=".9" strokeWidth="2.6" strokeLinecap="round" />
      {done && (
        <g>
          <g className="fill-tick">
            <circle cx="55" cy="92" r="15" fill="#04603f" />
            <path d="m48 92.5 5 5 9.5-10.500" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          <path className="sparkle" d="M93 56q1.2 6 7 7-5.8 1-7 7-1.2-6-7-7 5.8-1 7-7Z" fill="#ffc92e" />
          <path className="sparkle" style={{ animationDelay: '-1.3s' }} d="M15 78q1 5 6 6-5 1-6 6-1-5-6-6 5-1 6-6Z" fill="#fff" />
        </g>
      )}
    </svg>
  );
}
