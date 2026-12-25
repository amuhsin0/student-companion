'use client';

import { ArrowLeft, ArrowRight, Check, CloudUpload, Download, HardDrive, ImageIcon, ImagePlus, Mic, Music, Pause, PencilLine, Play, RotateCcw, Trash2, Upload, X } from '@/components/icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSynced } from '@/lib/changes';
import type { Folder } from '@/lib/courses';
import { clock, filesApi, openFile, rememberFile, saveName, saveToDevice, type FilesApi, type Place, type Storage, type StudyFile } from '@/lib/files';
import { useWaiting } from '@/lib/offline-store';
import { onSent } from '@/lib/outbox';
import { realId } from '@/lib/pending-ids';
import { photoToKeep } from '@/lib/photo';
import { onRecordingSaved, startRecording, useRecorder } from '@/lib/recorder';
import { fileSize } from '@/lib/tutor';
import { useAuth } from './auth-provider';
import { MoveToFolder } from './folders';
import { useI18n } from './i18n-provider';
import { LoadingLine } from './ui';

/** A file on its way to the server: where it goes, how far it is, and, if it failed, why and a way to try again. */
export interface Sending { key: number; to: string; name: string; progress: number; error: string | null; again: () => void }
let nextKey = 1;

/** The files being sent from this screen, one row each. */
export function useSending() {
  const { err } = useI18n();
  const [sending, setSending] = useState<Sending[]>([]);
  /**
   * Sends one: `work` does it, telling how far it is, and its row goes once that is done. Resolves when it is done or has
   * failed (its row then says why, with a way to try again), so files can be sent one after another.
   */
  const start = useCallback((to: string, name: string, work: (progress: (share: number) => void) => Promise<void>) => {
    const key = nextKey++;
    const patch = (p: Partial<Sending>) => setSending((all) => all.map((x) => (x.key === key ? { ...x, ...p } : x)));
    const go = async () => {
      patch({ error: null, progress: 0 });
      try {
        await work((progress) => patch({ progress }));
        setSending((all) => all.filter((x) => x.key !== key));
      } catch (e) {
        patch({ error: err(e) });
      }
    };
    setSending((all) => [...all, { key, to, name, progress: 0, error: null, again: () => void go() }]);
    return go();
  }, [err]);
  const dismiss = useCallback((key: number) => setSending((all) => all.filter((x) => x.key !== key)), []);
  return { sending, start, dismiss };
}

/** The files being sent, with how far each is, or why it failed and a way to try again. */
export function SendingList({ items, onDismiss }: { items: Sending[]; onDismiss: (key: number) => void }) {
  const { t, fill } = useI18n();
  if (!items.length) return null;
  return (
    <ul className="space-y-2">
      {items.map((s) => (
        <li key={s.key} className="list-row">
          <Upload size={19} aria-hidden className="shrink-0 text-blue" />
          <div className="min-w-0 flex-1">
            <p dir="auto" className="truncate text-sm font-medium text-ink">{s.name}</p>
            {s.error ? (
              <p role="alert" className="text-xs text-error">{s.error}</p>
            ) : (
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label={fill(t.files.sending, { title: s.name })} aria-valuenow={Math.round(s.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-blue-fill transition-[width] duration-300" style={{ width: `${Math.max(6, s.progress * 100)}%` }} />
              </div>
            )}
          </div>
          {s.error && (
            <>
              <IconButton icon={RotateCcw} label={t.common.tryAgain} onClick={s.again} />
              <IconButton icon={X} label={t.common.close} onClick={() => onDismiss(s.key)} />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A file's name without its ending, such as ".jpg", for its title. */
export const withoutExtension = (name: string) => name.replace(/\.[A-Za-z0-9]{1,5}$/, '').trim() || name;

/** The length of a sound file chosen on this device, or null when the browser cannot tell. */
export function lengthOf(file: Blob): Promise<number | null> {
  return new Promise((done) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    const end = (n: number | null) => { clearTimeout(timer); URL.revokeObjectURL(url); done(n); };
    const timer = setTimeout(() => end(null), 4000);
    a.onloadedmetadata = () => end(Number.isFinite(a.duration) ? Math.round(a.duration) : null);
    a.onerror = () => end(null);
    a.preload = 'metadata';
    a.src = url;
  });
}

/**
 * A person's own photos and voice recordings on a note: add, look at, listen to, rename, save to the device and delete.
 * `ready` gives the note to put a new one on; a note that was never saved is saved first. (A course's are in its Files box.)
 */
export function Attachments({ uni, place, ready, name }: {
  uni: string;
  place: Place | null;
  ready?: () => Promise<Place | null>;
  /** The note's name, for a recording's title. */
  name: string;
}) {
  const { t, err, fill, date } = useI18n();
  const tf = t.files;
  const client = useMemo(() => filesApi(uni, true), [uni]);
  const [files, setFiles] = useState<StudyFile[] | null>(place ? null : []);
  const [storage, setStorage] = useState<Storage | null>(null);
  const { sending, start, dismiss } = useSending();
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const photos = useRef<HTMLInputElement>(null);
  const sounds = useRef<HTMLInputElement>(null);
  const recorder = useRecorder();
  const { user } = useAuth();
  const outbox = useWaiting(user.id);
  const at = place ? ('courseId' in place ? place.courseId : place.noteId) : null;
  const here = useRef(at);
  here.current = at;

  const load = useCallback(async () => {
    if (!place) return setFiles([]);
    try {
      const r = await client.list(place);
      if (here.current !== at) return;
      setFiles(r.files);
      setStorage(r.storage);
    } catch (e) {
      setFiles((f) => f ?? []);
      setError(err(e));
    }
  }, [client, at, err]); // eslint-disable-line react-hooks/exhaustive-deps
  // A photo can finish after its new note was saved, so it asks for the list of the place on screen then, not when it started.
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    setFiles(at ? null : []);
    setError(null);
    void load();
  }, [load, at]);
  useSynced(() => void load());
  useEffect(() => onRecordingSaved((f) => {
    if ((f.courseId ?? f.noteId) !== here.current) return;
    // Kept on this device to upload later: shown at once (the list may not be readable offline).
    if (f.waiting) return setFiles((all) => (all && !all.some((x) => x.id === f.id) ? [...all, f] : all));
    void load();
  }), [load]);
  // A file that waited on this device was uploaded: it takes its new place.
  useEffect(() => onSent((w, made) => {
    if (w.kind === 'doc' || realId(w.noteId ?? w.courseId ?? '') !== realId(here.current ?? '')) return;
    const f = made as StudyFile;
    setFiles((all) => all && (all.some((x) => x.id === w.id) ? all.map((x) => (x.id === w.id ? f : x)) : [...all, f]));
    setViewing((v) => (v === w.id ? f.id : v));
  }), []);
  // One deleted from the waiting files elsewhere goes from here too.
  const waitingKey = outbox.list.map((w) => w.id).join(' ');
  useEffect(() => {
    const still = new Set(waitingKey ? waitingKey.split(' ') : []);
    setFiles((all) => (all?.some((x) => x.waiting && !still.has(x.id)) ? all.filter((x) => !x.waiting || still.has(x.id)) : all));
  }, [waitingKey]);

  const send = (to: Place, label: string, make: () => Promise<{ kind: 'photo' | 'audio'; blob: Blob; thumb?: string | null; durationSec?: number | null; filename: string }>) =>
    start('courseId' in to ? to.courseId : to.noteId, label, async (progress) => {
      const { blob, ...meta } = await make();
      const f = await client.send({ ...meta, title: label, ...to }, blob, progress);
      rememberFile(f.id, blob);
      // Kept on this device to upload later: shown at once (the list may not be readable offline).
      if (f.waiting) {
        if (('courseId' in to ? to.courseId : to.noteId) === here.current) setFiles((all) => [...(all ?? []), f]);
        return;
      }
      await latest.current();
    });

  /** Where a new photo or recording goes. Saves a new note first. */
  const target = async () => place ?? (await ready?.()) ?? null;

  const addPhotos = async (chosen: File[]) => {
    const to = await target();
    if (!to) return;
    // One after another: a phone has the memory to shrink one large photo at a time.
    for (const file of chosen) await send(to, withoutExtension(file.name), async () => ({ kind: 'photo', filename: file.name, ...(await photoToKeep(file)) }));
  };
  const addSounds = async (chosen: File[]) => {
    const to = await target();
    if (!to) return;
    for (const file of chosen) await send(to, withoutExtension(file.name), async () => ({ kind: 'audio', filename: file.name, blob: file, durationSec: await lengthOf(file) }));
  };
  const record = async () => {
    const to = await target();
    const now = date(new Date(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    // A note without a title of its own is already named after this moment.
    if (to) void startRecording({ uni, ...to, title: name.includes(now) ? name : `${name.slice(0, 120)} · ${now}`, place: name });
  };
  const pick = (input: React.RefObject<HTMLInputElement | null>) => input.current?.click();
  const chosen = (add: (f: File[]) => Promise<void>) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = [...(e.target.files ?? [])];
    e.target.value = '';
    setError(null);
    if (list.length) void add(list);
  };

  const shown = files ?? [];
  const pictures = shown.filter((f) => f.kind === 'photo');
  const audio = shown.filter((f) => f.kind === 'audio');
  const change = (f: StudyFile) => setFiles((all) => all?.map((x) => (x.id === f.id ? f : x)) ?? null);
  const remove = async (f: StudyFile) => {
    if (!confirm(fill(tf.deleteConfirm, { title: f.title }))) return false;
    try {
      await client.remove(f.id);
      await load();
      return true;
    } catch (e) {
      setError(err(e));
      return false;
    }
  };
  const going = sending.filter((s) => s.to === at);
  const busyRecording = recorder.phase !== 'idle' && recorder.phase !== 'refused';

  return (
    <div className="space-y-4 p-4">
      <input ref={photos} type="file" accept="image/*,.heic,.heif" multiple aria-label={tf.addPhotos} className="sr-only" tabIndex={-1} onChange={chosen(addPhotos)} />
      <input ref={sounds} type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.aac" multiple aria-label={tf.addSound} className="sr-only" tabIndex={-1} onChange={chosen(addSounds)} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busyRecording} onClick={() => void record()} className="btn-primary"><Mic size={19} aria-hidden />{tf.record}</button>
        <button type="button" onClick={() => pick(photos)} className="btn-ghost px-3 py-2 text-sm font-semibold"><ImagePlus size={19} aria-hidden />{tf.addPhotos}</button>
        <button type="button" onClick={() => pick(sounds)} className="btn-ghost px-3 py-2 text-sm font-semibold"><Music size={18} aria-hidden />{tf.addSound}</button>
      </div>
      {error && <p role="alert" className="text-xs text-error">{error}</p>}

      <SendingList items={going} onDismiss={dismiss} />

      {files === null ? (
        <LoadingLine />
      ) : (
        <>
          {audio.length > 0 && (
            <ul className="space-y-2">
              {audio.map((f) => <Recording key={f.id} f={f} client={client} onChange={change} onDelete={() => void remove(f)} onError={(e) => setError(err(e))} />)}
            </ul>
          )}
          {pictures.length > 0 && (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {pictures.map((f) => (
                <li key={f.id}>
                  <button type="button" onClick={() => setViewing(f.id)} aria-label={`${fill(tf.openPhoto, { title: f.title })}${f.waiting ? ` · ${t.offline.waitingBadge}` : ''}`} title={f.title} className="group relative block aspect-square w-full overflow-hidden rounded-2xl border border-line bg-bg-subtle">
                    {f.thumb
                      ? <img src={f.thumb} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
                      : <span className="grid size-full place-items-center p-2 text-muted"><ImageIcon size={26} aria-hidden /></span>}
                    {f.waiting && <span aria-hidden className="absolute bottom-1.5 end-1.5 grid size-6 place-items-center rounded-full bg-surface-solid text-blue shadow-sm ring-1 ring-line"><CloudUpload size={16} /></span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!shown.length && !going.length && <p className="text-sm text-muted">{tf.empty}</p>}
        </>
      )}

      {storage && storage.used > 0 && (
        <div className="flex items-center gap-2 border-t border-line pt-3 text-xs text-muted">
          <HardDrive size={17} aria-hidden className="shrink-0" />
          <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-line" aria-hidden><span className={`block h-full rounded-full ${storage.used / storage.limit > 0.85 ? 'bg-error-fill' : 'bg-blue-fill'}`} style={{ width: `${Math.min(100, Math.max(2, (storage.used / storage.limit) * 100))}%` }} /></span>
          {fill(tf.storage, { used: fileSize(storage.used), limit: fileSize(storage.limit) })}
        </div>
      )}
      {viewing && <Viewer photos={pictures} id={viewing} client={client} onMove={setViewing} onClose={() => setViewing(null)} onChange={change} onDelete={remove} />}
    </div>
  );
}

export function IconButton({ icon: Icon, label, onClick, disabled, danger = false, light = false }: { icon: typeof X; label: string; onClick: () => void; disabled?: boolean; danger?: boolean; light?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className={`grid size-9 shrink-0 place-items-center rounded-xl transition-colors disabled:opacity-50 ${light ? 'bg-white/10 text-white hover:bg-white/25' : danger ? 'text-muted hover:bg-error/10 hover:text-error' : 'text-muted hover:bg-bg-subtle hover:text-ink'}`}>
      <Icon size={20} aria-hidden />
    </button>
  );
}

/** Saves a file to the device, fetching it first if it is not here yet. Shows how far it is. */
export function SaveButton({ title, get, filename, light = false, onError }: { title: string; get: (onProgress: (share: number) => void) => Promise<Blob>; filename: string; light?: boolean; onError: (e: unknown) => void }) {
  const { t, fill } = useI18n();
  const [share, setShare] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  if (share !== null) return <span role="status" className={`grid size-9 shrink-0 place-items-center text-3xs font-bold tabular-nums ${light ? 'text-white' : 'text-blue'}`}>{Math.round(share * 100)}%</span>;
  return (
    <IconButton
      icon={done ? Check : Download}
      label={fill(t.files.saveAria, { title })}
      light={light}
      onClick={async () => {
        setShare(0);
        try {
          await saveToDevice(await get(setShare), filename);
          setDone(true);
          setTimeout(() => setDone(false), 2500);
        } catch (e) {
          onError(e);
        } finally {
          setShare(null);
        }
      }}
    />
  );
}

/** A title that turns into a box to type a new one in. */
function Title({ f, client, onChange, onError, className = '' }: { f: StudyFile; client: FilesApi; onChange: (f: StudyFile) => void; onError: (e: unknown) => void; className?: string }) {
  const { t, fill } = useI18n();
  const [text, setText] = useState<string | null>(null);
  if (text === null) {
    return (
      <span className="flex min-w-0 items-center gap-1">
        <span dir="auto" className={`truncate text-sm font-medium ${className}`}>{f.title}</span>
        <button type="button" aria-label={fill(t.files.renameAria, { title: f.title })} onClick={() => setText(f.title)} className="shrink-0 rounded p-1 opacity-60 hover:opacity-100"><PencilLine size={16} aria-hidden /></button>
      </span>
    );
  }
  const save = async () => {
    const title = text.trim();
    setText(null);
    if (!title || title === f.title) return;
    onChange({ ...f, title });
    await client.rename(f.id, title).then(onChange).catch((e) => { onChange(f); onError(e); });
  };
  return (
    <input
      autoFocus dir="auto" aria-label={t.files.name} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); void save(); }
        if (e.key === 'Escape') { e.stopPropagation(); setText(null); }
      }}
      className="input w-full py-1 text-sm !text-ink"
    />
  );
}

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
/** Only one recording plays at a time. */
let playing: HTMLAudioElement | null = null;

function Recording({ f, client, onChange, onDelete, onError }: { f: StudyFile; client: FilesApi; onChange: (f: StudyFile) => void; onDelete: () => void; onError: (e: unknown) => void }) {
  const { t, fill, parts, date } = useI18n();
  const tf = t.files;
  const audio = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<number | null>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(f.durationSec ?? 0);
  const [speed, setSpeed] = useState(1);
  // A recording from a browser does not say how long it is: the player finds its end once, then starts from the beginning.
  const measuring = useRef(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const toggle = async () => {
    const a = audio.current!;
    if (url) return a.paused ? void a.play().catch(onError) : a.pause();
    setLoading(0);
    try {
      setUrl(URL.createObjectURL(await openFile(client, f, setLoading)));
    } catch (e) {
      onError(e);
    } finally {
      setLoading(null);
    }
  };
  const ready = () => {
    const a = audio.current!;
    if (measuring.current) return;
    if (Number.isFinite(a.duration)) {
      setLength(a.duration);
      void a.play().catch(() => {});
    } else {
      measuring.current = true;
      a.currentTime = 1e7;
    }
  };
  const measured = () => {
    const a = audio.current!;
    if (!measuring.current || !Number.isFinite(a.duration)) return;
    measuring.current = false;
    setLength(a.duration);
    a.currentTime = 0;
    void a.play().catch(() => {});
  };

  return (
    <li className="rounded-2xl border border-line bg-bg-subtle p-3">
      <audio
        ref={audio}
        src={url ?? undefined}
        onLoadedMetadata={ready}
        onDurationChange={measured}
        onPlay={(e) => {
          if (playing && playing !== e.currentTarget) playing.pause();
          playing = e.currentTarget;
          e.currentTarget.playbackRate = speed;
          setOn(true);
        }}
        onPause={() => setOn(false)}
        onEnded={() => { setOn(false); setAt(0); }}
        onTimeUpdate={(e) => !measuring.current && setAt(e.currentTarget.currentTime)}
      />
      <div className="flex items-center gap-3">
        <button type="button" disabled={loading !== null} onClick={() => void toggle()} aria-label={fill(on ? tf.pauseAria : tf.playAria, { title: f.title })} className="tone-navy grid size-11 shrink-0 place-items-center rounded-full text-white shadow-md transition-transform active:scale-95">
          {loading !== null ? <span role="status" className="text-3xs font-bold tabular-nums">{Math.round(loading * 100)}%</span> : on ? <Pause size={21} aria-hidden /> : <Play size={21} aria-hidden className="translate-x-px" />}
        </button>
        <div className="min-w-0 flex-1">
          <Title f={f} client={client} onChange={onChange} onError={onError} className="text-ink" />
          <p className="text-xs text-muted">{parts([length ? clock(length) : '', date(f.createdAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), fileSize(f.size)])}</p>
          {f.waiting && <p className="text-xs font-medium text-blue"><CloudUpload size={15} aria-hidden className="me-1 inline-block align-[-2px]" />{t.offline.waitingBadge}</p>}
        </div>
        <SaveButton title={f.title} get={(p) => openFile(client, f, p)} filename={saveName(f)} onError={onError} />
        <IconButton icon={Trash2} label={fill(tf.deleteAria, { title: f.title })} danger onClick={onDelete} />
      </div>
      {url && (
        <div dir="ltr" className="fade-in mt-2.5 flex items-center gap-2.5">
          <span className="w-11 text-end font-mono text-2xs tabular-nums text-muted">{clock(at)}</span>
          <input type="range" min={0} max={Math.max(1, length)} step={1} value={Math.min(at, length)} aria-label={tf.position} aria-valuetext={clock(at)}
            onChange={(e) => { const to = Number(e.target.value); setAt(to); if (audio.current) audio.current.currentTime = to; }}
            className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--fill-1)]" />
          <span className="w-11 font-mono text-2xs tabular-nums text-muted">{clock(length)}</span>
          <button type="button" aria-label={fill(tf.speedAria, { n: speed })} onClick={() => { const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!; setSpeed(next); if (audio.current) audio.current.playbackRate = next; }}
            className="min-w-11 rounded-lg bg-surface px-1.5 py-1 text-2xs font-bold tabular-nums text-ink ring-1 ring-line hover:ring-blue/40">{speed}×</button>
        </div>
      )}
    </li>
  );
}

/** One photo over the whole screen, with the next and the one before a tap, a key or a swipe away. On a course, with its folders to move it between. */
export function Viewer({ photos, id, client, onMove, onClose, onChange, onDelete, folders = [], onFolder }: { photos: StudyFile[]; id: string; client: FilesApi; onMove: (id: string) => void; onClose: () => void; onChange: (f: StudyFile) => void; onDelete: (f: StudyFile) => Promise<boolean>; folders?: Folder[]; onFolder?: (f: StudyFile, folderId: string | null) => void }) {
  const { t, fill, err, dir } = useI18n();
  const tf = t.files;
  const dialog = useRef<HTMLDialogElement>(null);
  const i = photos.findIndex((p) => p.id === id);
  const f = photos[i];
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const touch = useRef<number | null>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    setUrl(null);
    setError(null);
    if (!f) return;
    let made: string | null = null;
    let gone = false;
    openFile(client, f).then((b) => { if (!gone) setUrl((made = URL.createObjectURL(b))); }).catch((e) => !gone && setError(err(e)));
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [client, f?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return null;
  const step = (by: number) => { const next = photos[i + by]; if (next) onMove(next.id); };
  const side = dir === 'rtl' ? -1 : 1;

  return (
    <dialog
      ref={dialog}
      aria-label={f.title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClose={onClose}
      onKeyDown={(e) => {
        if ((e.target as HTMLElement).tagName === 'INPUT') return;
        if (e.key === 'ArrowRight') step(side);
        if (e.key === 'ArrowLeft') step(-side);
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/95 p-0 text-white backdrop:bg-black/80"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="min-w-0 flex-1"><Title key={f.id} f={f} client={client} onChange={onChange} onError={(e) => setError(err(e))} className="text-white" /></div>
          {onFolder && <MoveToFolder light folders={folders} value={f.folderId} title={f.title} onMove={(to) => onFolder(f, to)} />}
          <SaveButton key={`s${f.id}`} light title={f.title} get={(p) => openFile(client, f, p)} filename={saveName(f)} onError={(e) => setError(err(e))} />
          <IconButton light icon={Trash2} label={fill(tf.deleteAria, { title: f.title })} onClick={() => void onDelete(f).then((gone) => gone && onClose())} />
          <IconButton light icon={X} label={t.common.close} onClick={onClose} />
        </div>
        <div
          className="relative grid min-h-0 flex-1 grid-cols-1 grid-rows-1 place-items-center px-2 pb-[max(1rem,env(safe-area-inset-bottom))]"
          onTouchStart={(e) => { touch.current = e.touches.length === 1 ? e.touches[0]!.clientX : null; }}
          onTouchEnd={(e) => {
            const from = touch.current;
            touch.current = null;
            const by = from === null ? 0 : e.changedTouches[0]!.clientX - from;
            // Only while not zoomed in: then a drag moves the photo.
            if (Math.abs(by) > 60 && (window.visualViewport?.scale ?? 1) <= 1.01) step(by < 0 ? side : -side);
          }}
        >
          {error ? (
            <p role="alert" className="mx-14 max-w-md text-center text-sm">{error}</p>
          ) : (
            <img src={url ?? f.thumb ?? undefined} alt={f.title} onError={() => url && setError(tf.cannotShow)} className={`max-h-full max-w-full rounded-lg object-contain transition-[filter] ${url ? '' : 'w-full blur-md'}`} />
          )}
          {i > 0 && <span className="absolute start-3 top-1/2 -translate-y-1/2"><IconButton light icon={dir === 'rtl' ? ArrowRight : ArrowLeft} label={tf.previous} onClick={() => step(-1)} /></span>}
          {i < photos.length - 1 && <span className="absolute end-3 top-1/2 -translate-y-1/2"><IconButton light icon={dir === 'rtl' ? ArrowLeft : ArrowRight} label={tf.next} onClick={() => step(1)} /></span>}
        </div>
      </div>
    </dialog>
  );
}
