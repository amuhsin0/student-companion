'use client';

// How the app is connected, as a little sky in the corner beside the logo: nothing while all is well, night with a moon and
// stars while it is offline, and the sun comes up when the internet is back. By day a small arrow shows what goes up (changes and files
// that waited) or comes down (Settings › Everything offline). A tap says a little more.
import { useEffect, useId, useRef, useState } from 'react';
import { useChanges } from '@/lib/changes';
import { keepingAll, keptShare, useKeepAll } from '@/lib/keep-all';
import { onBackOnline, probe, useOffline } from '@/lib/network';
import { useWaiting } from '@/lib/offline-store';
import { fileSize } from '@/lib/tutor';
import { useAuth } from './auth-provider';
import { useI18n } from './i18n-provider';
import { Sky } from './net-sky';

type Mode = 'night' | 'day' | 'up' | 'down';
/** How long the sun shows after the internet is back. */
const SUNRISE = 2800;

/** What the sign shows now, or null for nothing. */
export function useNet() {
  const { t, plural, fill } = useI18n();
  const { user } = useAuth();
  const offline = useOffline();
  const { list, sending } = useWaiting(user.id);
  const changes = useChanges(user.id);
  const keep = useKeepAll();
  const [back, setBack] = useState(false);

  // The sun comes up only after a real night: a request that failed once is not worth telling.
  const since = useRef(0);
  useEffect(() => { if (offline) since.current = Date.now(); }, [offline]);
  useEffect(() => {
    let id = 0;
    const stop = onBackOnline(() => {
      if (Date.now() - since.current < 1500) return;
      setBack(true);
      window.clearTimeout(id);
      id = window.setTimeout(() => setBack(false), SUNRISE);
    });
    return () => {
      stop();
      window.clearTimeout(id);
    };
  }, []);

  const files = list.filter((w) => !w.error).length;
  const waiting = files + changes.waiting;
  const mode: Mode | null = offline ? 'night' : back ? 'day' : waiting ? 'up' : keepingAll(keep) ? 'down' : null;
  const waits = waiting ? plural(changes.waiting ? t.offline.changes : t.offline.waiting, waiting) : null;
  const word = mode === 'night' ? t.offline.off : mode === 'day' ? t.offline.back : mode === 'up' ? t.offline.sending : `${Math.floor(keptShare(keep) * 100)}%`;
  const more = mode === 'night' ? [t.offline.about, waits]
    : mode === 'up' ? [changes.sending ? t.offline.savingChanges : Object.keys(sending).length ? t.offline.uploading : waits]
    : mode === 'down' ? [t.keepAll.title, keep.phase === 'keeping' ? `${fill(t.keepAll.files, { done: keep.done, total: keep.total })}${t.common.dot}${fill(t.keepAll.size, { done: fileSize(keep.bytes), total: fileSize(keep.size) })}` : t.keepAll.looking]
    : [];
  return { mode, word, count: mode === 'night' ? waiting : 0, more: more.filter((x): x is string => !!x) };
}
export type Net = ReturnType<typeof useNet>;

/**
 * The sign itself. `bar`: on the phone's top bar, where it takes the place of the app's name. Otherwise a row of its own in the
 * computer's sidebar, only the picture when that is folded.
 */
export function NetSign({ net, bar = false }: { net: Net; bar?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // What it showed last stays on it while it goes.
  const [last, setLast] = useState(net);
  if (net.mode && (net.mode !== last.mode || net.word !== last.word || net.count !== last.count || net.more.join() !== last.more.join())) setLast(net);
  const show = net.mode ? net : last;
  const on = !!net.mode;
  const box = useRef<HTMLDivElement>(null);
  const about = useId();

  useEffect(() => { if (!on || !show.more.length) setOpen(false); }, [on, show.more.length]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div ref={box} data-on={on || undefined} inert={!on} className={bar ? 'net-bar' : 'net-row'}>
      <div className={bar ? 'min-w-0 max-w-full' : 'min-h-0'}>
        <span className={`relative inline-flex max-w-full ${bar ? '' : 'mb-3 mt-1.5'}`}>
          <button
            type="button"
            onClick={() => {
              setOpen((o) => !o && show.more.length > 0);
              // Someone who looks may know the internet is back.
              if (show.mode === 'night') probe();
            }}
            aria-expanded={open}
            aria-controls={open ? about : undefined}
            title={bar ? undefined : show.more.join(' ')}
            data-mode={show.mode ?? undefined}
            className="net"
          >
            <span aria-hidden className="net-shoot" />
            <Sky className="h-[1.6rem] w-[2.2rem]" />
            <span key={show.mode === 'down' ? 'down' : show.word} className="net-word nav-label min-w-0 truncate tabular-nums">{show.word}</span>
          </button>
          {/* How much waits, on its corner like the bell's. */}
          {show.count > 0 && <span key={show.count} aria-hidden className="app-badge pointer-events-none absolute -end-1 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-sun px-1 text-2xs font-extrabold leading-none text-on-sun">{show.count > 99 ? '99+' : show.count}</span>}
        </span>
        {/* Said once for each change, not for every percent. */}
        <span role="status" className="sr-only">{!on ? '' : show.mode === 'night' ? t.offline.off : show.mode === 'day' ? t.offline.back : ''}</span>
        {open && (
          <div id={about} className={bar ? 'glass-float menu-in absolute start-0 top-full mt-3 w-[17.5rem] max-w-[calc(100vw-6rem)] rounded-[20px] p-4' : 'fade-in nav-wide mb-4 rounded-2xl border border-line bg-bg-subtle p-3'}>
            {show.more.map((line, i) => <p key={i} className={`text-sm text-ink ${i ? 'mt-2 font-bold' : ''}`}>{line}</p>)}
          </div>
        )}
      </div>
    </div>
  );
}
