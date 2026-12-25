'use client';

import {
  ArrowLeft, Bot, Check, CheckCheck, ChevronRight, CircleAlert, CloudCheck, CloudDownload, CloudUpload, Download, FilePdf, FileText, FileUp, Files,
  FolderInput, FolderOpen, FolderOutput, FolderPlus, HardDrive, ImageIcon, ImagePlus, LayoutGrid, List, Mic, Music, Pause, PencilLine, Play,
  Plus, RotateCw, SquareCheckBig, Trash2, X, type IconType,
} from '@/components/icons';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSynced } from '@/lib/changes';
import { TUTOR_ON } from '@/lib/features';
import { folderColor, freeFolderColor, type CoursesApi, type Folder } from '@/lib/courses';
import { clock, filesApi, openDocument, openFile, rememberFile, saveName, saveToDevice, type FilesApi, type OwnKind, type Storage, type StudyFile } from '@/lib/files';
import { useFound } from '@/lib/find';
import { isOfflineError, useOffline } from '@/lib/network';
import { keepKey, useKept, useWaiting, type Waiting } from '@/lib/offline-store';
import { onSent, retryWaiting } from '@/lib/outbox';
import { realId } from '@/lib/pending-ids';
import { photoToKeep } from '@/lib/photo';
import { onRecordingSaved, startRecording, useRecorder } from '@/lib/recorder';
import { fileSize, type CourseDocument, type DocumentsApi } from '@/lib/tutor';
import { IconButton, lengthOf, SendingList, useSending, Viewer, withoutExtension } from './attachments';
import { useAuth } from './auth-provider';
import { FolderCard, FolderMenu, FolderNameForm, FolderRow, NewFolderButton, type FolderChange } from './folders';
import { useI18n } from './i18n-provider';
import { Menu, MenuChoice, MenuItem, MenuSeparator, MENU_ITEMS } from './menu';
import { PdfMaker, type FromPhoto } from './pdf-maker';
import { prepareReader, Reader } from './reader';
import { PanelHead, Skeleton } from './ui';

type Run = <T>(fn: () => Promise<T>) => Promise<T | undefined>;
type View = 'grid' | 'list';

/** One thing in the box: a course material (a PDF or text file), or one of the person's own photos, recordings or PDFs. */
type Item =
  | { key: string; kind: 'doc'; title: string; createdAt: string; folderId: string | null; doc: CourseDocument }
  | { key: string; kind: OwnKind; title: string; createdAt: string; folderId: string | null; file: StudyFile };

const VIEW_KEY = 'zanora-files-view';
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
/** The kinds of course material that can be added. */
const PAPERS = '.pdf,.txt,.md,application/pdf,text/plain,text/markdown';

/**
 * Does work for each of a few files, three at a time (the server limits how fast one person can ask), and says when each
 * one is done. Resolves with the first error, if any, after all of them have been tried.
 */
async function inTurn<T>(list: T[], work: (x: T) => Promise<unknown>, onEach: () => void): Promise<unknown> {
  let failed: unknown = null;
  let next = 0;
  const lane = async () => {
    while (next < list.length) {
      const x = list[next++]!;
      try {
        await work(x);
      } catch (e) {
        failed ??= e;
      }
      onEach();
    }
  };
  await Promise.all([lane(), lane(), lane()]);
  return failed;
}

/**
 * A long press with a finger: chooses a file, as on a phone's own files app. A mouse's right click keeps its own menu.
 * `ended()` is true once after a long press, so the tap that ends it does nothing more.
 */
function useLongPress(onLong: () => void) {
  const timer = useRef<number | null>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const finger = useRef(false);
  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  return {
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        fired.current = false;
        finger.current = e.pointerType !== 'mouse';
        if (!finger.current) return;
        from.current = { x: e.clientX, y: e.clientY };
        stop();
        timer.current = window.setTimeout(() => {
          timer.current = null;
          fired.current = true;
          navigator.vibrate?.(12);
          onLong();
        }, 450);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (timer.current !== null && from.current && Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 10) stop();
      },
      onPointerUp: stop,
      onPointerCancel: stop,
      onPointerLeave: stop,
      onContextMenu: (e: React.MouseEvent) => { if (finger.current) e.preventDefault(); },
    },
    ended: () => {
      const was = fired.current;
      fired.current = false;
      return was;
    },
  };
}

const isPdf = (d: CourseDocument) => d.mime === 'application/pdf' || /\.pdf$/i.test(d.filename);
/** "PDF", "TXT" or "MD", for the corner of a material. */
const endingOf = (d: CourseDocument) => (isPdf(d) ? 'PDF' : (d.filename.split('.').pop() ?? '').slice(0, 4).toUpperCase() || 'TXT');

const idOf = (i: Item) => (i.kind === 'doc' ? i.doc.id : i.file.id);
/** Still only on this device, waiting to be uploaded. */
const waitingItem = (i: Item) => !!(i.kind === 'doc' ? i.doc.waiting : i.file.waiting);
/** The name a file is kept under on this device for offline. */
const keptKeyOf = (i: Item) => keepKey(i.kind === 'doc' ? 'doc' : 'file', idOf(i));

/** Where a file still on this device is: waiting, being uploaded (how far), or refused by the server. */
type Upload = { state: 'waiting' } | { state: 'sending'; share: number } | { state: 'refused'; entry: Waiting };

/** Grid or list, as the person last chose on this device. (The box shows only after the course is read, in the browser.) */
function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const choose = useCallback((v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* Shown this time only. */ }
  }, []);
  return [view, choose];
}

/**
 * Everything of a course's in one box, like the files app on a phone: the person's folders first, then the course's
 * materials and the person's own photos and recordings, newest first, as a grid or a list. Add puts new files in the open
 * folder; each file's ⋮ menu renames it, moves it to a folder, saves it to the device or deletes it. A recording plays in a
 * bar that stays in view while the person scrolls.
 */
export function CourseFiles({ uni, course, personal, client, docs, run, busy, tick }: {
  uni: string;
  course: { id: string; title: string; canEdit: boolean };
  /** A course of the person's own, with no lecturers or classmates. */
  personal: boolean;
  client: CoursesApi;
  docs: DocumentsApi;
  run: Run;
  busy: boolean;
  tick: number;
}) {
  const { t, fill, plural, parts, date, err } = useI18n();
  const ts = t.study;
  const tf = t.files;
  const co = t.courses;
  const tn = t.offline;
  const { user } = useAuth();
  const offline = useOffline();
  const kept = useKept();
  const outbox = useWaiting(user.id);
  const courseId = course.id;
  const store = useMemo(() => filesApi(uni, true), [uni]);
  const [view, setView] = useView();
  const [listed, setFolders] = useState<Folder[] | null>(null);
  // A folder made offline goes by the server's id as soon as it has one, before the list is read again.
  const folders = listed?.some((f) => realId(f.id) !== f.id) ? listed.map((f) => ({ ...f, id: realId(f.id) })) : listed;
  const [open, setOpen] = useState<string | null>(null);
  // The folder name being typed: a new folder's (id null) or a folder's new name.
  const [naming, setNaming] = useState<{ id: string | null } | null>(null);
  const [mine, setMine] = useState<StudyFile[] | null>(null);
  const [storage, setStorage] = useState<Storage | null>(null);
  const [papers, setPapers] = useState<CourseDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  // The course material, or the person's own PDF, open in the reader (`at`: the page to open it at).
  const [reading, setReading] = useState<CourseDocument | StudyFile | null>(null);
  const [readAt, setReadAt] = useState<number | undefined>(undefined);
  // Making a PDF from photos: those it starts with, and the folder it goes in.
  const [scanning, setScanning] = useState<{ from: FromPhoto[]; into: string | null } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  // How far each file being saved to the device is.
  const [saving, setSaving] = useState<Record<string, number>>({});
  // Choosing several files, to move or delete them together: whether it is on, the files chosen, and how far the work is.
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number; keeping?: boolean } | null>(null);
  const { sending, start, dismiss } = useSending();
  const recorder = useRecorder();
  const onError = useCallback((e: unknown) => setError(err(e)), [err]);
  // Opening a file without the internet that this device does not have: that is said plainly.
  const openError = useCallback((e: unknown) => setError(isOfflineError(e) ? t.offline.notKept : err(e)), [err, t]);
  const player = usePlayer(store, openError);
  const photoInput = useRef<HTMLInputElement>(null);
  const soundInput = useRef<HTMLInputElement>(null);
  const paperInput = useRef<HTMLInputElement>(null);

  const loadFolders = useCallback(() => client.folders(courseId).then(setFolders).catch(() => setFolders((f) => f ?? [])), [client, courseId]);
  const loadMine = useCallback(async () => {
    try {
      const r = await store.list({ courseId });
      setMine(r.files);
      setStorage(r.storage);
    } catch (e) {
      setMine((f) => f ?? []);
      setError(err(e));
    }
  }, [store, courseId, err]);
  const loadPapers = useCallback(() => docs.list(courseId).then(setPapers).catch(() => setPapers((p) => p ?? [])), [docs, courseId]);
  // The page's other changes (and a folder made, renamed or deleted) are followed by a new tick.
  useEffect(() => { void loadFolders(); void loadPapers(); }, [loadFolders, loadPapers, tick]);
  useEffect(() => { void loadMine(); }, [loadMine]);
  // Changes made offline have reached the server (the page reads the folders and materials again itself).
  useSynced(() => void loadMine());
  useEffect(() => onRecordingSaved((f) => {
    if (f.courseId !== courseId) return;
    // Kept on this device to upload later: shown at once (the list may not be readable offline).
    if (f.waiting) return setMine((all) => (all && !all.some((x) => x.id === f.id) ? [...all, f] : all));
    void loadMine();
    if (f.folderId) void loadFolders();
  }), [courseId, loadMine, loadFolders]);
  // A file that waited on this device was uploaded: it takes its new place, and whatever was open on it follows.
  const follow = player.follow;
  useEffect(() => onSent((w, made) => {
    if (w.courseId !== courseId || w.noteId) return;
    const swap = <T extends { id: string }>(all: T[] | null, now: T) => all && (all.some((x) => x.id === w.id) ? all.map((x) => (x.id === w.id ? now : x)) : [...all, now]);
    if (w.kind === 'doc') setPapers((all) => swap(all, made as CourseDocument));
    else setMine((all) => swap(all, made as StudyFile));
    const [from, into] = w.kind === 'doc' ? [`d${w.id}`, `d${made.id}`] : [`f${w.id}`, `f${made.id}`];
    setRenaming((r) => (r === from ? into : r));
    setPicked((was) => (was.has(from) ? new Set([...was].map((k) => (k === from ? into : k))) : was));
    setViewing((v) => (v === w.id ? made.id : v));
    follow(w.id, made.id);
    if (w.folderId) void loadFolders();
  }), [courseId, loadFolders, follow]);
  // One deleted from the waiting files elsewhere (or after signing out in another tab) goes from here too.
  const waitingKey = outbox.list.map((w) => w.id).join(' ');
  useEffect(() => {
    const still = new Set(waitingKey ? waitingKey.split(' ') : []);
    const drop = <T extends { id: string; waiting?: boolean }>(all: T[] | null) => (all?.some((x) => x.waiting && !still.has(x.id)) ? all.filter((x) => !x.waiting || still.has(x.id)) : all);
    setMine(drop);
    setPapers(drop);
  }, [waitingKey]);

  const current = (open && folders?.find((f) => f.id === realId(open))) || null;
  const at = current?.id ?? null;
  const items: Item[] | null = mine && papers
    ? [
      ...papers.map((d): Item => ({ key: `d${d.id}`, kind: 'doc', title: d.title, createdAt: d.createdAt, folderId: d.folderId ? realId(d.folderId) : null, doc: d })),
      ...mine.map((f): Item => ({ key: `f${f.id}`, kind: f.kind, title: f.title, createdAt: f.createdAt, folderId: f.folderId ? realId(f.folderId) : null, file: f })),
    ]
    : null;
  const here = items?.filter((i) => i.folderId === at).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) ?? null;
  const photosHere = (here ?? []).flatMap((i) => (i.kind === 'photo' ? [i.file] : []));
  const going = sending.filter((s) => s.to === courseId);
  const recording = recorder.phase !== 'idle' && recorder.phase !== 'refused';

  const go = (id: string | null) => {
    setNaming(null);
    setRenaming(null);
    setViewing(null);
    stopPicking();
    setOpen(id);
  };

  // ---- Choosing several ----
  const chosenItems = here?.filter((i) => picked.has(i.key)) ?? [];
  // The person's own photos and recordings are theirs to change; a course's materials, its staff's.
  const mayChange = (i: Item) => i.kind !== 'doc' || course.canEdit;
  function stopPicking() {
    setPicking(false);
    setPicked(new Set());
  }
  const pick = (key: string, on?: boolean) => setPicked((was) => {
    const next = new Set(was);
    if (on ?? !next.has(key)) next.add(key);
    else next.delete(key);
    return next;
  });
  const startPicking = (key?: string) => {
    setRenaming(null);
    setNaming(null);
    setPicking(true);
    if (key) pick(key, true);
  };
  const allPicked = !!here?.length && chosenItems.length === here.length;
  const pickAll = () => setPicked(allPicked ? new Set() : new Set(here?.map((i) => i.key)));
  const step = () => setBulk((b) => b && { ...b, done: b.done + 1 });
  const moveMany = async (to: string | null) => {
    const list = chosenItems.filter((i) => i.folderId !== to);
    if (!list.length) return stopPicking();
    setError(null);
    setBulk({ done: 0, total: list.length });
    // Shown at once; read again from the server if any of it failed.
    const docIds = new Set(list.flatMap((i) => (i.kind === 'doc' ? [i.doc.id] : [])));
    const fileIds = new Set(list.flatMap((i) => (i.kind !== 'doc' ? [i.file.id] : [])));
    setPapers((all) => all?.map((d) => (docIds.has(d.id) ? { ...d, folderId: to } : d)) ?? null);
    setMine((all) => all?.map((f) => (fileIds.has(f.id) ? { ...f, folderId: to } : f)) ?? null);
    const failed = await inTurn(list, (i) => (i.kind === 'doc' ? client.placeDocument(i.doc.id, to) : store.move(i.file.id, to)), step);
    setBulk(null);
    stopPicking();
    if (failed) {
      onError(failed);
      void loadMine();
      void loadPapers();
    }
    void loadFolders();
  };
  const removeMany = async () => {
    const list = chosenItems.filter(mayChange);
    if (!list.length || !confirm(plural(ts.deleteMany, list.length))) return;
    setError(null);
    setBulk({ done: 0, total: list.length });
    const failed = await inTurn(list, async (i) => {
      if (i.kind === 'doc') return docs.remove(i.doc.id);
      await store.remove(i.file.id);
      if (player.current === i.file.id) player.stop();
    }, step);
    setBulk(null);
    stopPicking();
    if (failed) onError(failed);
    await Promise.all([loadMine(), loadPapers(), loadFolders()]);
  };
  /** Saves the chosen files on this device, to open without the internet. */
  const keepMany = async () => {
    const list = chosenItems.filter((i) => !onDevice(i));
    if (!list.length) return stopPicking();
    setError(null);
    setBulk({ done: 0, total: list.length, keeping: true });
    const failed = await inTurn(list, (i) => fetchToDevice(i), step);
    setBulk(null);
    stopPicking();
    if (failed) openError(failed);
  };

  // The chosen photos as one PDF, in the order they were added.
  const photosChosen = chosenItems.flatMap((i) => (i.kind === 'photo' ? [i.file] : [])).reverse();
  const makeFromChosen = () => {
    setScanning({ from: photosChosen.map((f) => ({ get: () => openFile(store, f) })), into: at });
    stopPicking();
  };

  // ---- Adding ----
  const send = (into: string | null, label: string, make: () => Promise<{ kind: OwnKind; blob: Blob; thumb?: string | null; durationSec?: number | null; filename: string }>) =>
    start(courseId, label, async (progress) => {
      const { blob, ...meta } = await make();
      const f = await store.send({ ...meta, title: label, courseId, folderId: into }, blob, progress);
      rememberFile(f.id, blob);
      // Kept on this device to upload later: shown at once (the list may not be readable offline).
      if (f.waiting) {
        setMine((all) => [...(all ?? []), f]);
        return;
      }
      await loadMine();
      if (into) void loadFolders();
    });
  const addPhotos = async (chosen: File[]) => {
    const into = at;
    // One after another: a phone has the memory to shrink one large photo at a time.
    for (const file of chosen) await send(into, withoutExtension(file.name), async () => ({ kind: 'photo', filename: file.name, ...(await photoToKeep(file)) }));
  };
  const addSounds = async (chosen: File[]) => {
    const into = at;
    for (const file of chosen) await send(into, withoutExtension(file.name), async () => ({ kind: 'audio', filename: file.name, blob: file, durationSec: await lengthOf(file) }));
  };
  const addPapers = async (chosen: File[]) => {
    const into = at;
    for (const file of chosen) {
      await start(courseId, file.name, async (progress) => {
        const d = await docs.upload(courseId, file, withoutExtension(file.name), progress);
        if (into) await client.placeDocument(d.id, into);
        if (d.waiting) {
          setPapers((all) => [...(all ?? []), { ...d, folderId: into }]);
          return;
        }
        await loadPapers();
        if (into) void loadFolders();
      });
    }
  };
  const record = () => {
    const now = date(new Date(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    void startRecording({ uni, courseId, folderId: at, title: `${course.title.slice(0, 120)} · ${now}`, place: course.title });
  };
  const chosen = (add: (f: File[]) => Promise<void>) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = [...(e.target.files ?? [])];
    e.target.value = '';
    setError(null);
    if (list.length) void add(list);
  };

  // ---- One file ----
  const setPaper = (d: CourseDocument) => setPapers((all) => all?.map((x) => (x.id === d.id ? d : x)) ?? null);
  const setMineOne = (f: StudyFile) => setMine((all) => all?.map((x) => (x.id === f.id ? f : x)) ?? null);
  const move = async (item: Item, to: string | null) => {
    if (item.folderId === to) return;
    setError(null);
    if (item.kind === 'doc') {
      setPaper({ ...item.doc, folderId: to });
      try {
        await client.placeDocument(item.doc.id, to);
      } catch (e) {
        setPaper(item.doc);
        return onError(e);
      }
    } else {
      setMineOne({ ...item.file, folderId: to });
      try {
        setMineOne(await store.move(item.file.id, to));
      } catch (e) {
        setMineOne(item.file);
        return onError(e);
      }
    }
    void loadFolders();
  };
  const rename = async (item: Item, text: string | null) => {
    setRenaming(null);
    const title = text?.trim();
    if (!title || title === item.title) return;
    setError(null);
    if (item.kind === 'doc') {
      setPaper({ ...item.doc, title });
      // The answer does not say which of the person's folders it is in: it stays where it is.
      await docs.update(item.doc.id, { title }).then((d) => setPaper({ ...d, folderId: item.folderId })).catch((e) => { setPaper(item.doc); onError(e); });
    } else {
      setMineOne({ ...item.file, title });
      await store.rename(item.file.id, title).then(setMineOne).catch((e) => { setMineOne(item.file); onError(e); });
    }
  };
  const save = async (item: Item) => {
    if (saving[item.key] !== undefined) return;
    const progress = (share: number) => setSaving((s) => ({ ...s, [item.key]: share }));
    progress(0);
    try {
      if (item.kind === 'doc') await saveToDevice(await openDocument(store, item.doc, progress), item.doc.filename);
      else await saveToDevice(await openFile(store, item.file, progress), saveName(item.file));
    } catch (e) {
      openError(e);
    } finally {
      setSaving(({ [item.key]: _, ...rest }) => rest);
    }
  };
  const remove = async (item: Item): Promise<boolean> => {
    if (item.kind === 'doc') {
      if (!confirm(fill(co.deleteDocConfirm, { title: item.title }))) return false;
      // The page reads the materials and the folders again after it.
      return !!(await run(async () => { await docs.remove(item.doc.id); return true; }));
    }
    if (!confirm(fill(tf.deleteConfirm, { title: item.title }))) return false;
    try {
      await store.remove(item.file.id);
      if (player.current === item.file.id) player.stop();
      await loadMine();
      if (item.folderId) void loadFolders();
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  };
  // ---- On this device ----
  /** Where a file still on this device is: waiting, being uploaded, or refused by the server. */
  const uploadOf = (item: Item): Upload | null => {
    if (!waitingItem(item)) return null;
    const id = idOf(item);
    const share = outbox.sending[id];
    if (share !== undefined) return { state: 'sending', share };
    const entry = outbox.list.find((w) => w.id === id);
    return entry?.error ? { state: 'refused', entry } : { state: 'waiting' };
  };
  const onDevice = (item: Item) => waitingItem(item) || kept(keptKeyOf(item));
  // Offline, a file this device does not have cannot open: it shows faded.
  const faded = (item: Item) => offline && !onDevice(item);
  /** Fetches a file once, which keeps it on this device (lib/files.ts). */
  const fetchToDevice = (item: Item) => (item.kind === 'doc' ? openDocument(store, item.doc) : openFile(store, item.file));
  const keepOne = async (item: Item) => {
    if (saving[item.key] !== undefined) return;
    const progress = (share: number) => setSaving((s) => ({ ...s, [item.key]: share }));
    progress(0);
    try {
      await (item.kind === 'doc' ? openDocument(store, item.doc, progress) : openFile(store, item.file, progress));
    } catch (e) {
      openError(e);
    } finally {
      setSaving(({ [item.key]: _, ...rest }) => rest);
    }
  };

  const openItem = (item: Item, page?: number) => {
    if (faded(item)) return setError(tn.notKept);
    if (item.kind === 'photo') setViewing(item.file.id);
    else if (item.kind === 'audio') void player.toggle(item.file);
    else {
      setReadAt(page);
      setReading(item.kind === 'doc' ? item.doc : item.file);
    }
  };
  // A folder or file found with the search. A recording is only shown: nothing starts to play by itself.
  useFound('files', !!items && !!folders, (to) => {
    if (to.page !== 'courses' || to.course !== courseId || (!to.folder && !to.item)) return false;
    const item = items?.find((i) => i.key === to.item);
    if (to.folder || item) go(to.folder ?? item!.folderId);
    if (item && item.kind !== 'audio') openItem(item, to.at);
  });
  // A course with PDFs: the reader's code is fetched while the person looks around, so the first PDF opens at once.
  const hasPdf = !!papers?.some(isPdf) || !!mine?.some((f) => f.kind === 'pdf');
  useEffect(() => {
    if (!hasPdf) return;
    const id = window.setTimeout(prepareReader, 2500);
    return () => window.clearTimeout(id);
  }, [hasPdf]);
  const itemOf = (f: StudyFile) => here?.find((i) => i.kind !== 'doc' && i.file.id === f.id);

  // ---- Folders ----
  const addFolder = (name: string) => run(() => client.addFolder(courseId, name, freeFolderColor(folders ?? [])));
  const updateFolder = async (f: Folder, change: FolderChange) => {
    // Shown at once. The page reads the folders again after it is saved, or at once if that failed, to show them as they were.
    setFolders((all) => all?.map((x) => (x.id === f.id ? { ...x, ...change } : x)) ?? null);
    const done = await run(() => client.updateFolder(f.id, change));
    if (!done) void loadFolders();
    return done;
  };
  const removeFolder = async (f: Folder) => {
    if (!confirm(fill(ts.deleteFolderConfirm, { name: f.name }))) return;
    const done = await run(async () => { await client.removeFolder(f.id); return true; });
    if (!done) return;
    if (open === f.id) go(null);
    // Its photos and recordings are in no folder now. (The materials are read again with the page.)
    void loadMine();
  };
  const folderMenu = (f: Folder, className: string) => (
    <FolderMenu f={f} className={className} onRename={() => setNaming({ id: f.id })} onColor={(color) => void updateFolder(f, { color })} onDelete={() => void removeFolder(f)} />
  );
  const renamingFolder = naming?.id ? folders?.find((f) => f.id === realId(naming.id!)) : undefined;

  // ---- What each file shows ----
  const shortDate = (iso: string) => date(iso, { day: 'numeric', month: 'short' });
  const longDate = (iso: string) => date(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const docMeta = (d: CourseDocument, long: boolean): ReactNode => {
    if (d.status === 'failed') return <span className="text-error">{(d.error && t.errors.server[d.error]) || d.error}</span>;
    if (d.status === 'processing') return co.reading;
    return parts([long ? endingOf(d) : '', plural(co.pages, d.pageCount), long ? fileSize(d.size) : '', TUTOR_ON && course.canEdit && !d.aiEnabled ? co.hiddenFromTutor : '']);
  };
  const uploadText = (up: Upload) => (up.state === 'refused'
    ? fill(tn.refused, { reason: err(up.entry.error) })
    : up.state === 'sending' ? fill(tn.uploadingBadge, { n: Math.round(up.share * 100) }) : tn.waitingBadge);
  const uploadNote = (up: Upload): ReactNode => (up.state === 'refused'
    ? <span className="text-error">{uploadText(up)}</span>
    : <span className="font-medium text-blue"><CloudUpload size={15} aria-hidden className="me-1 inline-block align-[-2px]" />{uploadText(up)}</span>);
  const meta = (item: Item, long: boolean): ReactNode => {
    const up = uploadOf(item);
    if (up) return uploadNote(up);
    if (item.kind === 'doc') return docMeta(item.doc, long);
    const f = item.file;
    if (!long) return shortDate(f.createdAt);
    const length = player.current === f.id && player.length ? player.length : f.durationSec;
    return parts([f.kind === 'audio' && length ? clock(length) : f.kind === 'pdf' ? 'PDF' : '', longDate(f.createdAt), fileSize(f.size)]);
  };
  const labelOf = (item: Item) => {
    const up = uploadOf(item);
    const base = labelBase(item);
    return up ? `${base} · ${uploadText(up)}` : base;
  };
  const labelBase = (item: Item) => {
    if (item.kind === 'photo') return fill(tf.openPhoto, { title: item.title });
    if (item.kind === 'audio') return fill(player.current === item.file.id && player.on ? tf.pauseAria : tf.playAria, { title: item.title });
    return fill(tf.openPhoto, { title: item.title });
  };
  const itemMenu = (item: Item, grid: boolean) => (
    <ItemMenu
      item={item}
      folders={folders ?? []}
      canEdit={course.canEdit}
      variant={grid ? 'onImage' : 'plain'}
      className={grid ? 'absolute end-1.5 top-1.5' : 'absolute end-2 top-1/2 -translate-y-1/2'}
      act={{
        rename: () => setRenaming(item.key),
        move: (to) => void move(item, to),
        save: () => void save(item),
        remove: () => void remove(item),
        tutor: TUTOR_ON && course.canEdit && item.kind === 'doc' && item.doc.status === 'ready' && !item.doc.waiting
          ? () => void run(() => docs.update(item.doc.id, { aiEnabled: !item.doc.aiEnabled }))
          : undefined,
        keep: !offline && !onDevice(item) ? () => void keepOne(item) : undefined,
        retry: uploadOf(item)?.state === 'refused' ? () => { setError(null); void retryWaiting(user.id, idOf(item)); } : undefined,
      }}
    />
  );
  const playState = (item: Item) => (item.kind === 'audio'
    ? { on: player.current === item.file.id && player.on, loading: player.loading?.id === item.file.id ? player.loading.share : null, current: player.current === item.file.id }
    : { on: false, loading: null, current: false });

  const hint = personal ? ts.filesHintPersonal : course.canEdit ? ts.filesHintStaff : ts.filesHintStudent;
  const playing = player.current ? mine?.find((f) => f.id === player.current) : undefined;
  // The recording playing was deleted (here or on another device): it stops.
  const gone = !!player.current && !!mine && !playing;
  useEffect(() => { if (gone) player.stop(); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div data-thing="files" className="rounded-[inherit]" onKeyDown={(e) => { if (e.key === 'Escape' && picking && !bulk) { e.stopPropagation(); stopPicking(); } }}>
      <input ref={photoInput} type="file" accept="image/*,.heic,.heif" multiple aria-label={tf.addPhotos} className="sr-only" tabIndex={-1} onChange={chosen(addPhotos)} />
      <input ref={soundInput} type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.aac" multiple aria-label={tf.addSound} className="sr-only" tabIndex={-1} onChange={chosen(addSounds)} />
      {course.canEdit && <input ref={paperInput} type="file" accept={PAPERS} multiple aria-label={ts.uploadMaterial} className="sr-only" tabIndex={-1} onChange={chosen(addPapers)} />}

      {current ? (
        // An open folder: its name large (whole, however long), then the way back to all the files.
        <div className="px-5 pt-5">
          <div className="flex items-start gap-3">
            <span aria-hidden className={`tone-${folderColor(current)} grid size-10 shrink-0 place-items-center rounded-2xl text-white shadow-sm`}><FolderOpen size={22} /></span>
            <h2 className="min-w-0 flex-1 break-words pt-2 text-lg font-bold leading-snug text-ink"><bdi>{current.name}</bdi></h2>
            {folderMenu(current, 'mt-1 shrink-0')}
          </div>
          <nav aria-label={ts.filesTitle} className="mt-1.5 flex min-w-0 items-center gap-1 text-sm">
            <button type="button" onClick={() => go(null)} className="-ms-2 inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-blue transition-colors hover:bg-bg-subtle">
              <Files size={18} aria-hidden />{ts.filesTitle}
            </button>
            <ChevronRight size={17} aria-hidden className="shrink-0 text-muted rtl:-scale-x-100" />
            <bdi aria-current="page" className="min-w-0 truncate font-medium text-muted">{current.name}</bdi>
            <span aria-hidden className="shrink-0 text-muted">·</span>
            <span className="shrink-0 tabular-nums text-muted">{plural(ts.filesN, current.count)}</span>
          </nav>
          <p className="mt-0.5 text-xs text-muted">{ts.inFolder}</p>
        </div>
      ) : (
        <PanelHead icon={Files} tone="sun" title={ts.filesTitle} hint={hint} className="px-5 pt-5" />
      )}

      {picking ? (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-1 pt-4 sm:px-5">
          <button type="button" onClick={stopPicking} disabled={!!bulk} className="btn-ghost px-3 py-2 text-sm font-semibold"><X size={19} aria-hidden />{t.common.done}</button>
          <button type="button" onClick={pickAll} disabled={!!bulk || !here?.length} className="btn-ghost ms-auto px-3 py-2 text-sm font-semibold">
            <CheckCheck size={19} aria-hidden />{allPicked ? ts.pickNone : ts.pickAll}
          </button>
          <p className="w-full text-xs text-muted">{ts.pickHint}</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-1 pt-4 sm:px-5">
          <button type="button" disabled={recording} onClick={record} className="btn-primary"><Mic size={19} aria-hidden />{tf.record}</button>
          <Menu label={ts.addMenu} text={t.common.add} icon={Plus}>
            <MenuItem icon={ImagePlus} onSelect={() => photoInput.current?.click()}>{tf.addPhotos}</MenuItem>
            <MenuItem icon={FilePdf} onSelect={() => setScanning({ from: [], into: at })}>{t.pdf.title}</MenuItem>
            <MenuItem icon={Music} onSelect={() => soundInput.current?.click()}>{tf.addSound}</MenuItem>
            {course.canEdit && <MenuItem icon={FileUp} onSelect={() => paperInput.current?.click()}>{ts.uploadMaterial}</MenuItem>}
            {!current && (
              <>
                <MenuSeparator />
                <MenuItem icon={FolderPlus} onSelect={() => setNaming({ id: null })}>{ts.newFolder}</MenuItem>
              </>
            )}
          </Menu>
          <div className="ms-auto flex items-center gap-1.5">
            {!!here?.length && (
              <button type="button" onClick={() => startPicking()} aria-label={ts.selectFiles} title={ts.selectFiles}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold text-muted outline-none transition-colors hover:bg-bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-blue/50">
                <SquareCheckBig size={20} aria-hidden /><span aria-hidden className="hidden sm:inline">{ts.select}</span>
              </button>
            )}
            <ViewSwitch value={view} onChange={setView} />
          </div>
        </div>
      )}

      <div className="space-y-5 px-4 pb-5 pt-3 sm:px-5">
        {naming && (
          <FolderNameForm key={naming.id ?? 'new'} renaming={renamingFolder} busy={busy} onClose={() => setNaming(null)}
            onSave={(name) => (renamingFolder ? updateFolder(renamingFolder, { name }) : addFolder(name))} />
        )}
        {error && <p role="alert" className="text-xs text-error">{error}</p>}
        <SendingList items={going} onDismiss={dismiss} />

        {!current && folders && (
          // While files are being chosen, the folders rest: "Move" in the bar below puts the chosen files in one.
          <section inert={picking} className={`transition-opacity ${picking ? 'opacity-40' : ''}`}>
            <Heading>{ts.folders}<Count n={folders.length} /></Heading>
            {view === 'grid' ? (
              <ul className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6">
                {folders.map((f) => (
                  <li key={f.id} className="relative">
                    <FolderCard f={f} label={fill(ts.openFolder, { name: f.name, files: plural(ts.filesN, f.count) })} onOpen={() => go(f.id)} />
                    {folderMenu(f, 'absolute end-1 top-4')}
                  </li>
                ))}
                <li><NewFolderButton disabled={busy} onClick={() => setNaming({ id: null })} /></li>
              </ul>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
                {folders.map((f) => (
                  <li key={f.id} className="relative">
                    <FolderRow f={f} label={fill(ts.openFolder, { name: f.name, files: plural(ts.filesN, f.count) })} onOpen={() => go(f.id)} />
                    {folderMenu(f, 'absolute end-2 top-1/2 -translate-y-1/2')}
                  </li>
                ))}
                <li><NewFolderButton row disabled={busy} onClick={() => setNaming({ id: null })} /></li>
              </ul>
            )}
          </section>
        )}

        <section>
          {!current && here && here.length > 0 && <Heading>{plural(ts.filesN, here.length)}</Heading>}
          {!here ? (
            <Loading view={view} />
          ) : !here.length ? (
            !going.length && (
              <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
                {current ? ts.folderEmpty : items?.some((i) => i.folderId) ? ts.allInFolders : ts.boxEmpty}
              </p>
            )
          ) : view === 'grid' ? (
            <ul className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6">
              {here.map((item) => (
                <FileTile
                  key={item.key} item={item} label={labelOf(item)} meta={meta(item, false)} play={playState(item)} saving={saving[item.key]}
                  up={uploadOf(item)} faded={faded(item)}
                  renaming={renaming === item.key} onOpen={() => openItem(item)} onRename={(text) => void rename(item, text)} menu={itemMenu(item, true)}
                  chosen={picking ? picked.has(item.key) : null} onChoose={() => (picking && !bulk ? pick(item.key) : startPicking(item.key))}
                />
              ))}
            </ul>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
              {here.map((item) => (
                <FileRow
                  key={item.key} item={item} label={labelOf(item)} meta={meta(item, true)} play={playState(item)} saving={saving[item.key]}
                  up={uploadOf(item)} faded={faded(item)} kept={!waitingItem(item) && kept(keptKeyOf(item))}
                  renaming={renaming === item.key} onOpen={() => openItem(item)} onRename={(text) => void rename(item, text)} menu={itemMenu(item, false)}
                  chosen={picking ? picked.has(item.key) : null} onChoose={() => (picking && !bulk ? pick(item.key) : startPicking(item.key))}
                />
              ))}
            </ul>
          )}
        </section>
      </div>

      {picking ? (
        <PickBar
          n={chosenItems.length} bulk={bulk} folders={folders ?? []} deletable={chosenItems.filter(mayChange).length}
          keepable={offline ? 0 : chosenItems.filter((i) => !onDevice(i)).length}
          onPdf={photosChosen.length ? makeFromChosen : null}
          onMove={(folder) => void moveMany(folder)} onDelete={() => void removeMany()} onKeep={() => void keepMany()} onDone={stopPicking}
        />
      ) : playing && <NowPlaying f={playing} player={player} />}

      {storage && storage.used > 0 && (
        <div className="flex items-center gap-2 border-t border-line px-5 py-3 text-xs text-muted">
          <HardDrive size={17} aria-hidden className="shrink-0" />
          <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-line" aria-hidden><span className={`block h-full rounded-full ${storage.used / storage.limit > 0.85 ? 'bg-error-fill' : 'bg-blue-fill'}`} style={{ width: `${Math.min(100, Math.max(2, (storage.used / storage.limit) * 100))}%` }} /></span>
          {fill(tf.storage, { used: fileSize(storage.used), limit: fileSize(storage.limit) })}
        </div>
      )}

      {player.element}
      {reading && (
        'kind' in reading
          ? <Reader id={reading.id} title={reading.title} filename={saveName(reading)} pdf at={readAt} load={(progress) => openFile(store, reading, progress)} onClose={() => setReading(null)} />
          : <Reader id={reading.id} title={reading.title} filename={reading.filename} pdf={isPdf(reading)} at={readAt} load={(progress) => openDocument(store, reading, progress)} onClose={() => setReading(null)} />
      )}
      {scanning && (
        <PdfMaker
          title={`${course.title.slice(0, 100)} · ${date(new Date(), { day: 'numeric', month: 'short' })}`} from={scanning.from} onClose={() => setScanning(null)}
          onMade={({ title, ...pdf }) => void send(scanning.into, title, async () => ({ kind: 'pdf', ...pdf }))}
        />
      )}
      {viewing && (
        <Viewer
          photos={photosHere} id={viewing} client={store} onMove={setViewing} onClose={() => setViewing(null)} onChange={setMineOne}
          onDelete={async (f) => { const item = itemOf(f); return item ? remove(item) : false; }}
          folders={folders ?? []}
          onFolder={(f, to) => {
            const item = itemOf(f);
            if (item) void move(item, to);
            // Moved somewhere else: it is no longer among the photos shown here.
            if (to !== at) setViewing(null);
          }}
        />
      )}
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-muted">{children}</h3>;
}

function Count({ n }: { n: number }) {
  return <span className="rounded-full bg-bg-subtle px-1.5 py-px text-2xs font-semibold tabular-nums ring-1 ring-line">{n}</span>;
}

/** Grid or list. */
function ViewSwitch({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  const { t } = useI18n();
  const ts = t.study;
  const choice = (v: View, Icon: typeof List, label: string) => (
    <button
      type="button"
      aria-pressed={value === v}
      aria-label={label}
      title={label}
      onClick={() => onChange(v)}
      className={`grid size-8 place-items-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue/50 ${value === v ? 'bg-surface-solid text-ink shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink'}`}
    >
      <Icon size={19} aria-hidden />
    </button>
  );
  return (
    <div role="group" aria-label={ts.view} className="inline-flex gap-0.5 rounded-xl bg-bg-subtle p-1 ring-1 ring-line">
      {choice('grid', LayoutGrid, ts.gridView)}
      {choice('list', List, ts.listView)}
    </div>
  );
}

function Loading({ view }: { view: View }) {
  const { t } = useI18n();
  return (
    <div role="status">
      <span className="sr-only">{t.common.loading}</span>
      {view === 'grid' ? (
        <div className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6">
          {[0, 1, 2].map((n) => <div key={n}><Skeleton className="aspect-square rounded-[18px]" /><Skeleton className="mt-2 h-3 w-3/4" /></div>)}
        </div>
      ) : (
        <div className="space-y-3">{[0, 1, 2].map((n) => <Skeleton key={n} className="h-12 rounded-2xl" />)}</div>
      )}
    </div>
  );
}

type Play = { on: boolean; loading: number | null; current: boolean };

/** The round tick on a file while files are being chosen: empty, or filled when this one is chosen. */
function Tick({ on, onImage, className = '' }: { on: boolean; onImage: boolean; className?: string }) {
  const off = onImage ? 'bg-black/25 text-transparent ring-2 ring-white/90' : 'bg-surface-solid text-transparent ring-2 ring-line';
  return (
    <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full transition-colors ${on ? 'bg-blue-fill text-white ring-2 ring-white' : off} ${className}`}>
      <Check size={17} />
    </span>
  );
}

/**
 * One file in the grid: a picture of it (the photo itself, a page, or a play button), and its name under it. While files
 * are being chosen (`chosen` is not null), a tap chooses it or leaves it out; a long press starts choosing with it.
 */
function FileTile({ item, label, meta, play, saving, up, faded, renaming, onOpen, onRename, menu, chosen, onChoose }: {
  item: Item; label: string; meta: ReactNode; play: Play; saving: number | undefined; up: Upload | null; faded: boolean; renaming: boolean;
  onOpen: () => void; onRename: (text: string | null) => void; menu: ReactNode; chosen: boolean | null; onChoose: () => void;
}) {
  const { t, fill } = useI18n();
  const press = useLongPress(onChoose);
  const choosing = chosen !== null;
  const name = (
    <span className="mt-1.5 block px-0.5">
      <bdi className="line-clamp-2 break-words text-xs font-semibold leading-snug text-ink">{item.title}</bdi>
      <span className="block truncate text-2xs text-muted">{meta}</span>
    </span>
  );
  return (
    <li data-thing={`file-${item.key}`} className="relative rounded-[18px]">
      <button
        type="button" {...press.handlers} onClick={() => { if (!press.ended()) (choosing ? onChoose : onOpen)(); }}
        aria-label={choosing ? item.title : label} aria-pressed={choosing ? chosen : undefined} title={item.title}
        className={`group block w-full select-none text-start outline-none transition-opacity [-webkit-touch-callout:none] ${faded ? 'opacity-45' : ''}`}
      >
        <span className={`relative block aspect-square overflow-hidden rounded-[18px] bg-bg-subtle ring-1 transition-[transform,box-shadow,scale] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-md)] group-focus-visible:ring-2 group-focus-visible:ring-blue group-active:scale-[0.97] ${chosen ? 'scale-[0.92] ring-[3px] ring-blue' : play.current ? 'ring-2 ring-blue' : 'ring-line'}`}>
          <Preview item={item} play={play} />
          {up && <UploadChip up={up} />}
          {saving !== undefined && (
            <span role="status" className="absolute inset-0 grid place-items-center bg-black/45 text-sm font-bold tabular-nums text-white">{Math.round(saving * 100)}%</span>
          )}
          {choosing && <Tick on={chosen} onImage className="absolute start-1.5 top-1.5" />}
        </span>
        {!renaming && name}
      </button>
      {renaming && <div className="mt-1.5"><RenameBox value={item.title} label={fill(t.files.renameAria, { title: item.title })} onDone={onRename} /></div>}
      {!choosing && menu}
    </li>
  );
}

/** The picture of a file in the grid. */
function Preview({ item, play }: { item: Item; play: Play }) {
  if (item.kind === 'photo') {
    return item.file.thumb
      ? <img src={item.file.thumb} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
      : <span className="grid size-full place-items-center text-muted"><ImageIcon size={26} aria-hidden /></span>;
  }
  if (item.kind === 'audio') {
    const length = item.file.durationSec;
    return (
      <span className="tone-navy absolute inset-0">
        <Mic size={17} aria-hidden className="absolute start-2.5 top-2.5 text-white/75" />
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-11 place-items-center rounded-full bg-white text-[#172554] shadow-md transition-transform group-active:scale-95">
            <PlayIcon play={play} />
          </span>
        </span>
        {!!length && <span className="absolute bottom-2 start-2 rounded-md bg-black/30 px-1.5 py-0.5 font-mono text-2xs font-semibold tabular-nums text-white">{clock(length)}</span>}
      </span>
    );
  }
  if (item.kind === 'pdf') {
    return (
      <span className="absolute inset-0 bg-bg-subtle">
        {item.file.thumb
          ? <img src={item.file.thumb} alt="" loading="lazy" className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-105" />
          : <span className="grid size-full place-items-center text-error"><FilePdf size={34} aria-hidden /></span>}
        <span aria-hidden className="absolute bottom-2 start-2 rounded-md bg-error-fill px-1.5 py-0.5 text-3xs font-bold tracking-wide text-white">PDF</span>
      </span>
    );
  }
  if (item.kind !== 'doc') return null;
  const d = item.doc;
  const pdf = isPdf(d);
  return (
    <span className="absolute inset-0 grid place-items-center bg-gradient-to-b from-bg-subtle to-line/70">
      <span aria-hidden className="flex aspect-[3/4] w-[46%] flex-col gap-1.5 rounded-md bg-surface-solid p-2 pt-2.5 shadow-[var(--shadow-sm)] ring-1 ring-line">
        <span className={`h-1 w-2/3 rounded-full ${pdf ? 'bg-error/40' : 'bg-blue/40'}`} />
        <span className="h-1 w-full rounded-full bg-line" />
        <span className="h-1 w-full rounded-full bg-line" />
        <span className="h-1 w-4/5 rounded-full bg-line" />
      </span>
      <span aria-hidden className={`absolute bottom-2 start-2 rounded-md px-1.5 py-0.5 text-3xs font-bold tracking-wide text-white ${pdf ? 'bg-error-fill' : 'bg-blue-fill'}`}>{endingOf(d)}</span>
      {d.status === 'failed' && <CircleAlert size={19} aria-hidden className="absolute bottom-2 end-2 text-error" />}
    </span>
  );
}

/** The corner of a file still on this device: waiting to upload, how far it is, or refused by the server. */
function UploadChip({ up }: { up: Upload }) {
  const base = 'absolute bottom-1.5 end-1.5 grid h-6 min-w-6 place-items-center rounded-full bg-surface-solid px-1 shadow-sm ring-1 ring-line';
  if (up.state === 'refused') return <span aria-hidden className={`${base} text-error`}><CircleAlert size={17} /></span>;
  if (up.state === 'sending') return <span aria-hidden className={`${base} text-3xs font-bold tabular-nums text-blue`}>{Math.round(up.share * 100)}%</span>;
  return <span aria-hidden className={`${base} text-blue`}><CloudUpload size={17} /></span>;
}

function PlayIcon({ play, size = 18 }: { play: Play; size?: number }) {
  if (play.loading !== null) return <span role="status" className="text-3xs font-bold tabular-nums">{Math.round(play.loading * 100)}%</span>;
  return play.on ? <Pause size={size} aria-hidden /> : <Play size={size} aria-hidden className="translate-x-px" />;
}

/** One file in the list: a small picture of it, its name, and what it is. */
function FileRow({ item, label, meta, play, saving, up, faded, kept, renaming, onOpen, onRename, menu, chosen, onChoose }: {
  item: Item; label: string; meta: ReactNode; play: Play; saving: number | undefined; up: Upload | null; faded: boolean; kept: boolean; renaming: boolean;
  onOpen: () => void; onRename: (text: string | null) => void; menu: ReactNode; chosen: boolean | null; onChoose: () => void;
}) {
  const { t, fill } = useI18n();
  const press = useLongPress(onChoose);
  const choosing = chosen !== null;
  const thumb = <Thumb item={item} play={play} />;
  if (renaming) {
    return (
      <li className="flex items-center gap-3 py-2.5 pe-12 ps-3">
        {thumb}
        <div className="min-w-0 flex-1"><RenameBox value={item.title} label={fill(t.files.renameAria, { title: item.title })} onDone={onRename} /></div>
      </li>
    );
  }
  return (
    <li data-thing={`file-${item.key}`} className={`relative ${chosen || play.current ? 'bg-blue-pale/60' : ''}`}>
      <button
        type="button" {...press.handlers} onClick={() => { if (!press.ended()) (choosing ? onChoose : onOpen)(); }}
        aria-label={choosing ? item.title : label} aria-pressed={choosing ? chosen : undefined} title={item.title}
        className={`flex w-full min-w-0 select-none items-center gap-3 py-2.5 ps-3 text-start outline-none transition-[background-color,opacity] [-webkit-touch-callout:none] hover:bg-bg-subtle focus-visible:bg-bg-subtle ${choosing ? 'pe-3' : 'pe-12'} ${faded ? 'opacity-45' : ''}`}
      >
        {choosing && <Tick on={chosen} onImage={false} />}
        {thumb}
        <span className="min-w-0 flex-1">
          <bdi className="block truncate text-sm font-semibold text-ink">{item.title}</bdi>
          <span className="block truncate text-xs text-muted">
            {meta}
            {kept && !up && (
              <span title={t.offline.kept} className="ms-1.5 inline-block align-[-3px] text-success">
                <CloudCheck size={17} aria-hidden /><span className="sr-only">{t.offline.kept}</span>
              </span>
            )}
          </span>
        </span>
        {saving !== undefined && <span role="status" className="shrink-0 text-2xs font-bold tabular-nums text-blue">{Math.round(saving * 100)}%</span>}
      </button>
      {!choosing && menu}
    </li>
  );
}

/** The small picture of a file in the list. */
function Thumb({ item, play }: { item: Item; play: Play }) {
  if (item.kind === 'photo') {
    return (
      <span aria-hidden className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-bg-subtle text-muted ring-1 ring-line">
        {item.file.thumb ? <img src={item.file.thumb} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon size={21} />}
      </span>
    );
  }
  if (item.kind === 'audio') {
    return <span aria-hidden className="tone-navy grid size-11 shrink-0 place-items-center rounded-full text-white shadow-sm"><PlayIcon play={play} size={20} /></span>;
  }
  if (item.kind === 'pdf') {
    return <span aria-hidden className="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl bg-error/10 text-error"><FilePdf size={26} /></span>;
  }
  if (item.kind !== 'doc') return null;
  const pdf = isPdf(item.doc);
  return (
    <span aria-hidden className={`flex size-11 shrink-0 flex-col items-center justify-center rounded-xl ${item.doc.status === 'failed' ? 'bg-error/10 text-error' : pdf ? 'bg-error/10 text-error' : 'bg-blue-pale text-blue'}`}>
      <FileText size={20} />
      <span className="mt-0.5 text-3xs font-bold leading-none">{endingOf(item.doc)}</span>
    </span>
  );
}

/** A box to type a file's new name in. Enter or leaving it saves; Escape keeps the old name. */
function RenameBox({ value, label, onDone }: { value: string; label: string; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      autoFocus dir="auto" aria-label={label} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => finish(text)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(text); }
        if (e.key === 'Escape') { e.stopPropagation(); finish(null); }
      }}
      onFocus={(e) => e.currentTarget.select()}
      className="input w-full py-1 text-sm"
    />
  );
}

/** A file's ⋮ menu. */
function ItemMenu({ item, folders, canEdit, variant, className, act }: {
  item: Item; folders: Folder[]; canEdit: boolean; variant: 'plain' | 'onImage'; className: string;
  act: { rename: () => void; move: (to: string | null) => void; save: () => void; remove: () => void; tutor?: () => void; keep?: () => void; retry?: () => void };
}) {
  const { t, fill } = useI18n();
  return (
    <Menu label={fill(t.study.folderMenu, { name: item.title })} variant={variant} className={className}>
      <ItemActions item={item} folders={folders} canEdit={canEdit} act={act} />
    </Menu>
  );
}

/** What can be done to a file. "Move to folder" shows the folders in the same menu, with the way back. */
function ItemActions({ item, folders, canEdit, act }: {
  item: Item; folders: Folder[]; canEdit: boolean;
  act: { rename: () => void; move: (to: string | null) => void; save: () => void; remove: () => void; tutor?: () => void; keep?: () => void; retry?: () => void };
}) {
  const { t } = useI18n();
  const ts = t.study;
  const co = t.courses;
  const [moving, setMoving] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const turned = useRef(false);
  // After turning to the folders or back: the keyboard goes to the first item there.
  useEffect(() => {
    if (!turned.current) {
      turned.current = true;
      return;
    }
    box.current?.querySelector<HTMLElement>(MENU_ITEMS)?.focus({ preventScroll: true });
  }, [moving]);
  // The person's own photos and recordings are theirs to change; a course's materials, its staff's.
  const mayChange = item.kind !== 'doc' || canEdit;

  if (moving) {
    return (
      <div ref={box} role="none">
        <MenuItem icon={ArrowLeft} iconClassName="rtl:-scale-x-100" keep onSelect={() => setMoving(false)}>{t.common.back}</MenuItem>
        <MenuSeparator />
        <MenuChoice checked={item.folderId === null} lead={<FolderOutput size={19} aria-hidden className="shrink-0 text-muted" />} onSelect={() => act.move(null)}>{ts.noFolder}</MenuChoice>
        {folders.map((f) => (
          <MenuChoice key={f.id} checked={item.folderId === f.id} lead={<span aria-hidden className={`tone-${folderColor(f)} size-4 shrink-0 rounded-[5px]`} />} onSelect={() => act.move(f.id)}>
            <bdi>{f.name}</bdi>
          </MenuChoice>
        ))}
      </div>
    );
  }
  return (
    <div ref={box} role="none">
      {act.retry && (
        <>
          <MenuItem icon={RotateCw} onSelect={act.retry}>{t.offline.tryAgain}</MenuItem>
          <MenuSeparator />
        </>
      )}
      {mayChange && <MenuItem icon={PencilLine} onSelect={act.rename}>{ts.rename}</MenuItem>}
      {folders.length > 0 && (
        <MenuItem icon={FolderInput} keep onSelect={() => setMoving(true)} end={<ChevronRight size={18} aria-hidden className="shrink-0 text-muted rtl:-scale-x-100" />}>
          {ts.moveItem}
        </MenuItem>
      )}
      <MenuItem icon={Download} onSelect={act.save}>{t.files.saveToDevice}</MenuItem>
      {act.keep && <MenuItem icon={CloudDownload} onSelect={act.keep}>{t.offline.keepOffline}</MenuItem>}
      {act.tutor && item.kind === 'doc' && <MenuItem icon={Bot} onSelect={act.tutor}>{item.doc.aiEnabled ? co.tutorUsesTitle : co.tutorHiddenTitle}</MenuItem>}
      {mayChange && (
        <>
          <MenuSeparator />
          <MenuItem icon={Trash2} danger onSelect={act.remove}>{t.common.delete}</MenuItem>
        </>
      )}
    </div>
  );
}

/** A button in the bar under the chosen files: its icon, with its word under it. */
const BAR_ACTION = 'flex min-w-16 flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-center text-2xs font-semibold leading-tight outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue/50 disabled:opacity-40';

function BarButton({ icon: Icon, label, title, onClick, disabled, danger = false }: { icon: IconType; label: string; title?: string; onClick: () => void; disabled: boolean; danger?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} title={title} aria-label={title ? label : undefined} className={`${BAR_ACTION} ${danger ? 'text-error hover:bg-error/10' : 'text-ink hover:bg-bg-subtle'}`}>
      <Icon size={19} aria-hidden />{label}
    </button>
  );
}

/**
 * What can be done to the files chosen: move them to a folder, keep them on this device for offline, or delete them. Stays
 * in view while scrolling.
 */
function PickBar({ n, bulk, folders, deletable, keepable, onPdf, onMove, onDelete, onKeep, onDone }: {
  n: number; bulk: { done: number; total: number; keeping?: boolean } | null; folders: Folder[]; deletable: number; keepable: number;
  /** Makes a PDF of the photos among them; null when there are none. */
  onPdf: (() => void) | null; onMove: (to: string | null) => void; onDelete: () => void; onKeep: () => void; onDone: () => void;
}) {
  const { t, fill, plural } = useI18n();
  const ts = t.study;
  const idle = !bulk && n > 0;
  return (
    <div role="region" aria-label={ts.pickBar} className="glass-float fade-in sticky bottom-24 z-10 mx-3 mb-3 flex flex-wrap items-center gap-1 rounded-2xl p-1.5 sm:mx-4 sm:flex-nowrap md:bottom-4">
      <IconButton icon={X} label={t.common.done} disabled={!!bulk} onClick={onDone} />
      <p role="status" className="min-w-0 flex-1 truncate text-sm font-semibold tabular-nums text-ink">
        {bulk ? fill(bulk.keeping ? t.offline.keeping : ts.pickWorking, { done: bulk.done, total: bulk.total }) : n ? plural(ts.picked, n) : ts.pickNothing}
      </p>
      {/* On a phone the actions have a row of their own, so the count and the longer words of some languages both fit. */}
      <div className="flex w-full items-start justify-around gap-1 border-t border-line pt-1 sm:w-auto sm:justify-end sm:border-0 sm:pt-0">
        {folders.length > 0 && (
          <Menu label={ts.moveMany} icon={FolderInput} text={ts.move} disabled={!idle} look={`${BAR_ACTION} text-ink hover:bg-bg-subtle`}>
            <MenuChoice checked={false} lead={<FolderOutput size={19} aria-hidden className="shrink-0 text-muted" />} onSelect={() => onMove(null)}>{ts.noFolder}</MenuChoice>
            {folders.map((f) => (
              <MenuChoice key={f.id} checked={false} lead={<span aria-hidden className={`tone-${folderColor(f)} size-4 shrink-0 rounded-[5px]`} />} onSelect={() => onMove(f.id)}>
                <bdi>{f.name}</bdi>
              </MenuChoice>
            ))}
          </Menu>
        )}
        <BarButton icon={FilePdf} label={t.pdf.make} disabled={!idle || !onPdf} onClick={() => onPdf?.()} />
        <BarButton icon={CloudDownload} label={t.offline.keepOffline} title={t.offline.keepMany} disabled={!idle || !keepable} onClick={onKeep} />
        <BarButton icon={Trash2} label={t.common.delete} danger disabled={!idle || !deletable} onClick={onDelete} />
      </div>
    </div>
  );
}

type Player = ReturnType<typeof usePlayer>;

/** One recording at a time, played in a bar of its own. */
function usePlayer(store: FilesApi, onError: (e: unknown) => void) {
  const audio = useRef<HTMLAudioElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<{ id: string; share: number } | null>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);
  const [speed, setSpeed] = useState(1);
  // A recording from a browser does not say how long it is: the player finds its end once, then starts from the beginning.
  const measuring = useRef(false);
  // The recording asked for last, so one that took longer to fetch does not start over it.
  const wanted = useRef<string | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const toggle = async (f: StudyFile) => {
    const a = audio.current;
    if (!a) return;
    if (current === f.id && url) {
      if (a.paused) void a.play().catch(onError);
      else a.pause();
      return;
    }
    if (wanted.current === f.id && loading) return;
    wanted.current = f.id;
    a.pause();
    setLoading({ id: f.id, share: 0 });
    try {
      const blob = await openFile(store, f, (share) => { if (wanted.current === f.id) setLoading({ id: f.id, share }); });
      if (wanted.current !== f.id) return;
      measuring.current = false;
      setAt(0);
      setLength(f.durationSec ?? 0);
      setCurrent(f.id);
      setUrl(URL.createObjectURL(blob));
    } catch (e) {
      if (wanted.current === f.id) onError(e);
    } finally {
      setLoading((l) => (l?.id === f.id ? null : l));
    }
  };
  const stop = () => {
    wanted.current = null;
    audio.current?.pause();
    setCurrent(null);
    setUrl(null);
    setOn(false);
    setAt(0);
  };
  const seek = (to: number) => {
    setAt(to);
    if (audio.current) audio.current.currentTime = to;
  };
  /** A recording that waited on this device was uploaded: the player keeps it, under its new name. */
  const follow = useCallback((from: string, to: string) => {
    setCurrent((c) => (c === from ? to : c));
    setLoading((l) => (l?.id === from ? { ...l, id: to } : l));
    if (wanted.current === from) wanted.current = to;
  }, []);
  const faster = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };

  const element = (
    <audio
      ref={audio}
      src={url ?? undefined}
      onLoadedMetadata={(e) => {
        const a = e.currentTarget;
        if (measuring.current) return;
        if (Number.isFinite(a.duration)) {
          setLength(a.duration);
          void a.play().catch(() => {});
        } else {
          measuring.current = true;
          a.currentTime = 1e7;
        }
      }}
      onDurationChange={(e) => {
        const a = e.currentTarget;
        if (!measuring.current || !Number.isFinite(a.duration)) return;
        measuring.current = false;
        setLength(a.duration);
        a.currentTime = 0;
        void a.play().catch(() => {});
      }}
      onPlay={(e) => { e.currentTarget.playbackRate = speed; setOn(true); }}
      onPause={() => setOn(false)}
      onEnded={() => { setOn(false); setAt(0); }}
      onTimeUpdate={(e) => { if (!measuring.current) setAt(e.currentTarget.currentTime); }}
    />
  );
  return { current, loading, on, at, length, speed, toggle, stop, seek, faster, follow, element };
}

/** The recording playing now: play and pause, where in it, how fast, and a way to close it. Stays in view while scrolling. */
function NowPlaying({ f, player }: { f: StudyFile; player: Player }) {
  const { t, fill } = useI18n();
  const tf = t.files;
  return (
    <div role="region" aria-label={t.study.nowPlaying} className="glass-float fade-in sticky bottom-24 z-10 mx-3 mb-3 rounded-2xl p-2.5 sm:mx-4 md:bottom-4">
      <div className="flex items-center gap-2.5">
        <button type="button" onClick={() => void player.toggle(f)} aria-label={fill(player.on ? tf.pauseAria : tf.playAria, { title: f.title })} className="tone-navy grid size-10 shrink-0 place-items-center rounded-full text-white shadow-md transition-transform active:scale-95">
          {player.on ? <Pause size={20} aria-hidden /> : <Play size={20} aria-hidden className="translate-x-px" />}
        </button>
        <div className="min-w-0 flex-1">
          <p dir="auto" className="truncate text-sm font-semibold text-ink">{f.title}</p>
          <div dir="ltr" className="mt-1 flex items-center gap-2">
            <span className="w-10 shrink-0 text-end font-mono text-2xs tabular-nums text-muted">{clock(player.at)}</span>
            <input
              type="range" min={0} max={Math.max(1, player.length)} step={1} value={Math.min(player.at, player.length)} aria-label={tf.position} aria-valuetext={clock(player.at)}
              onChange={(e) => player.seek(Number(e.target.value))}
              className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--fill-1)]"
            />
            <span className="w-10 shrink-0 font-mono text-2xs tabular-nums text-muted">{clock(player.length)}</span>
          </div>
        </div>
        <button type="button" aria-label={fill(tf.speedAria, { n: player.speed })} onClick={player.faster} className="min-w-11 shrink-0 rounded-lg bg-bg-subtle px-1.5 py-1 text-2xs font-bold tabular-nums text-ink ring-1 ring-line hover:ring-blue/40">
          {player.speed}×
        </button>
        <IconButton icon={X} label={t.common.close} onClick={player.stop} />
      </div>
    </div>
  );
}
