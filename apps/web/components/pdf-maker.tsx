'use client';

// Photos of pages to one PDF: take or choose photos, check that the paper was found in each, choose a look, and make the PDF. All
// of it happens on this device (lib/pages.ts); the PDF then goes to the course's files like anything else added there.
import {
  ArrowLeft, ArrowRight, Camera, Check, Download, Expand, FilePdf, ImagePlus, LoaderCircle, Plus, RotateCw, Scan, Share, Trash2, X, type IconType,
} from '@/components/icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { saveToDevice } from '@/lib/files';
import { drawPage, findAgain, makePdf, MAX_PAGES, photoPage, restWorker, turned, type Source } from '@/lib/pages';
import { sound, WHOLE, type Corners, type Look } from '@/lib/scan';
import { fileSize } from '@/lib/tutor';
import { useI18n } from './i18n-provider';
import { Segmented } from './ui';

/** A photo already in the app, to start with. */
export interface FromPhoto { get: () => Promise<Blob> }
interface Page extends Source {
  id: number;
  /** Goes up with each change, so its picture is drawn again. */
  rev: number;
  /** The picture on screen, and what it shows (keyOf). */
  view: string | null;
  shown: string | null;
}
let nextId = 1;
const keyOf = (p: Page, look: Look) => `${look} ${p.rev}`;
/** A PDF's file name: nothing a phone or computer refuses in one. */
const fileName = (title: string) => `${title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 150)}.pdf`;

export function PdfMaker({ title, from, onMade, onClose }: {
  /** The name it starts with. */
  title: string;
  from: FromPhoto[];
  onMade: (pdf: { blob: Blob; title: string; filename: string; thumb: string | null }) => void;
  onClose: () => void;
}) {
  const { t, fill, plural, err } = useI18n();
  const tp = t.pdf;
  const dialog = useRef<HTMLDialogElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [look, setLook] = useState<Look>('clean');
  const [adding, setAdding] = useState<{ done: number; total: number } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState(title);
  const [making, setMaking] = useState<number | null>(null);
  const [made, setMade] = useState<{ blob: Blob; title: string; pages: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only a phone or tablet has a camera to hold over a page.
  const [camera, setCamera] = useState(false);
  const all = useRef(pages);
  all.current = pages;
  const gone = useRef(false);

  useEffect(() => {
    dialog.current?.showModal();
    setCamera(matchMedia('(pointer: coarse)').matches);
    gone.current = false;
    return () => {
      gone.current = true;
      for (const p of all.current) if (p.view) URL.revokeObjectURL(p.view);
      restWorker();
    };
  }, []);

  const patch = useCallback((id: number, change: Partial<Page>) => setPages((now) => now.map((p) => (p.id === id ? { ...p, ...change } : p))), []);

  const add = async (photos: (() => Promise<Blob>)[]) => {
    const room = MAX_PAGES - all.current.length;
    setError(photos.length > room ? fill(tp.full, { n: MAX_PAGES }) : null);
    const list = photos.slice(0, room);
    if (!list.length) return;
    setAdding({ done: 0, total: list.length });
    // One after another: a phone has the memory to open one large photo at a time.
    for (const [i, get] of list.entries()) {
      try {
        const s = await photoPage(await get());
        if (gone.current) return;
        setPages((now) => [...now, { ...s, id: nextId++, rev: 0, view: null, shown: null }]);
      } catch (e) {
        if (gone.current) return;
        setError(err(e));
      }
      setAdding({ done: i + 1, total: list.length });
    }
    setAdding(null);
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !from.length) return;
    started.current = true;
    void add(from.map((f) => f.get));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = [...(e.target.files ?? [])];
    e.target.value = '';
    if (list.length) void add(list.map((f) => async () => f));
  };

  // The pages' pictures, drawn one at a time: the first that does not show how it is now.
  const next = making === null && !adding ? pages.find((p) => p.shown !== keyOf(p, look)) : undefined;
  const nextKey = next && `${next.id} ${keyOf(next, look)}`;
  useEffect(() => {
    if (!next) return;
    let stale = false;
    const shown = keyOf(next, look);
    drawPage(next, look, 640, 0.8).then((page) => {
      if (stale || gone.current) return;
      if (next.view) URL.revokeObjectURL(next.view);
      patch(next.id, { view: URL.createObjectURL(page.jpeg), shown });
    }, () => { if (!stale) patch(next.id, { shown }); });
    return () => { stale = true; };
  }, [nextKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = pages.findIndex((p) => p.id === editing);
  const page = pages[at];
  const change = (s: Partial<Source>) => { if (page) patch(page.id, { ...s, rev: page.rev + 1 }); };
  const shift = (by: number) => setPages((now) => {
    const i = now.findIndex((p) => p.id === editing);
    const to = i + by;
    if (i < 0 || to < 0 || to >= now.length) return now;
    const out = [...now];
    [out[i], out[to]] = [out[to]!, out[i]!];
    return out;
  });
  const drop = () => {
    if (!page) return;
    if (page.view) URL.revokeObjectURL(page.view);
    setPages((now) => now.filter((p) => p.id !== page.id));
    setEditing(null);
  };

  const make = async () => {
    const called = name.trim() || title;
    setError(null);
    setMaking(1);
    try {
      const { blob, thumb } = await makePdf(pages, look, called, (n) => { if (!gone.current) setMaking(n); });
      if (gone.current) return;
      setMade({ blob, title: called, pages: pages.length });
      body.current?.scrollTo(0, 0);
      onMade({ blob, title: called, filename: fileName(called), thumb });
    } catch (e) {
      if (!gone.current) setError(err(e));
    } finally {
      if (!gone.current) setMaking(null);
    }
  };
  const close = () => {
    if (editing !== null) return setEditing(null);
    if (making !== null) return;
    if (pages.length && !made && !confirm(tp.leave)) return;
    onClose();
  };

  const file = made && new File([made.blob], fileName(made.title), { type: 'application/pdf' });
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  const busy = !!adding || making !== null;

  return (
    <dialog
      ref={dialog}
      aria-label={tp.title}
      onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); close(); }}
      onClose={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-bg p-0 text-ink backdrop:bg-black/60 sm:m-auto sm:h-[min(52rem,calc(100dvh-3rem))] sm:w-[min(44rem,calc(100vw-3rem))] sm:rounded-3xl sm:shadow-2xl"
    >
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" aria-label={tp.camera} className="sr-only" tabIndex={-1} onChange={chosen} />
      <input ref={photoInput} type="file" accept="image/*,.heic,.heif" multiple aria-label={tp.choose} className="sr-only" tabIndex={-1} onChange={chosen} />
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-2 border-b border-line bg-surface-solid px-3 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
          <button type="button" onClick={close} disabled={making !== null} aria-label={page ? t.common.back : t.common.close} className="grid size-10 shrink-0 place-items-center rounded-xl text-ink outline-none transition-colors hover:bg-bg-subtle focus-visible:ring-2 focus-visible:ring-blue/50 disabled:opacity-40">
            {page ? <ArrowLeft size={22} aria-hidden className="rtl:-scale-x-100" /> : <X size={22} aria-hidden />}
          </button>
          <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{page ? fill(tp.page, { n: at + 1 }) : tp.title}</h2>
          {!page && !made && pages.length > 0 && <span className="shrink-0 rounded-full bg-bg-subtle px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ring-line">{plural(t.courses.pages, pages.length)}</span>}
        </header>

        {made ? (
          <div ref={body} className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto p-6 text-center">
            <span aria-hidden className="tone-teal sheet-up grid size-20 place-items-center rounded-[26px] text-white shadow-lg"><Check size={40} /></span>
            <h3 role="status" className="mt-5 text-2xl font-extrabold">{tp.ready}</h3>
            <p className="mt-1.5 max-w-sm break-words text-sm font-semibold"><bdi>{made.title}</bdi></p>
            <p className="mt-0.5 text-sm tabular-nums text-muted">{plural(t.courses.pages, made.pages)} · {fileSize(made.blob.size)}</p>
            <p className="mt-3 max-w-sm text-sm text-muted">{tp.saved}</p>
            <div className="mt-7 flex w-full max-w-xs flex-col gap-2.5">
              {canShare && (
                <button type="button" onClick={() => void navigator.share({ files: [file], title: made.title }).catch(() => {})} className="btn-primary w-full justify-center py-3"><Share size={20} aria-hidden />{tp.share}</button>
              )}
              <button type="button" onClick={() => void saveToDevice(made.blob, fileName(made.title))} className={`${canShare ? 'btn-ghost' : 'btn-primary'} w-full justify-center py-3 font-semibold`}><Download size={20} aria-hidden />{t.files.saveToDevice}</button>
              <button type="button" onClick={onClose} className="btn-ghost w-full justify-center py-3 font-semibold">{t.common.done}</button>
            </div>
          </div>
        ) : page ? (
          <Adjust
            key={page.id} page={page} first={at === 0} last={at === pages.length - 1}
            onCorners={(corners) => change({ corners })} onTurn={async () => { const s = await turned(page); if (!gone.current) change(s); }} onShift={shift} onDrop={drop} onDone={() => setEditing(null)}
          />
        ) : (
          <>
            <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
              {error && <p role="alert" className="mb-3 rounded-xl bg-error/10 px-3 py-2 text-sm text-error">{error}</p>}
              {!pages.length && !adding ? (
                <div className="flex min-h-full flex-col items-center justify-center py-6 text-center">
                  <span aria-hidden className="tone-orange grid size-20 place-items-center rounded-[26px] text-white shadow-lg"><FilePdf size={42} /></span>
                  <p className="mt-5 max-w-sm text-base text-muted">{tp.hint}</p>
                  <div className="mt-6 flex w-full max-w-xs flex-col gap-2.5">
                    {camera && <button type="button" onClick={() => cameraInput.current?.click()} className="btn-primary w-full justify-center py-3"><Camera size={21} aria-hidden />{tp.camera}</button>}
                    <button type="button" onClick={() => photoInput.current?.click()} className={`${camera ? 'btn-ghost font-semibold' : 'btn-primary'} w-full justify-center py-3`}><ImagePlus size={21} aria-hidden />{tp.choose}</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mb-4 flex justify-center">
                    <Segmented size="sm" label={tp.look} value={look} onChange={setLook} options={[{ id: 'clean', label: tp.clean }, { id: 'photo', label: tp.photo }, { id: 'ink', label: tp.ink }]} />
                  </div>
                  <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {pages.map((p, i) => (
                      <li key={p.id} className="fade-in">
                        <button type="button" disabled={making !== null} onClick={() => setEditing(p.id)} aria-label={fill(tp.adjust, { n: i + 1 })}
                          className="group relative block aspect-[3/4] w-full overflow-hidden rounded-2xl bg-bg-subtle ring-1 ring-line outline-none transition-transform active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-blue">
                          {p.view && <img src={p.view} alt="" className={`size-full object-contain p-1.5 transition-opacity ${p.shown === keyOf(p, look) ? '' : 'opacity-50'}`} />}
                          {p.shown !== keyOf(p, look) && making === null && <span className="absolute inset-0 grid place-items-center text-blue"><LoaderCircle size={24} aria-hidden className="motion-safe:animate-spin" /></span>}
                          <span aria-hidden className="absolute bottom-2 start-2 grid h-7 min-w-7 place-items-center rounded-full bg-blue-fill px-1.5 text-xs font-bold tabular-nums text-white shadow-sm">{i + 1}</span>
                        </button>
                      </li>
                    ))}
                    {pages.length < MAX_PAGES && making === null && (
                      <li>
                        {adding ? (
                          <span role="status" className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line p-2 text-center text-xs font-semibold text-muted">
                            <LoaderCircle size={24} aria-hidden className="text-blue motion-safe:animate-spin" />{fill(tp.adding, { done: Math.min(adding.done + 1, adding.total), total: adding.total })}
                          </span>
                        ) : (
                          <span className="flex aspect-[3/4] w-full flex-col gap-2">
                            {camera && <AddTile icon={Camera} label={tp.camera} onClick={() => cameraInput.current?.click()} />}
                            <AddTile icon={camera ? ImagePlus : Plus} label={tp.choose} onClick={() => photoInput.current?.click()} />
                          </span>
                        )}
                      </li>
                    )}
                  </ol>
                </>
              )}
            </div>
            {pages.length > 0 && (
              <form onSubmit={(e) => { e.preventDefault(); if (!busy) void make(); }} className="flex flex-wrap items-end gap-2.5 border-t border-line bg-surface-solid px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3 sm:px-5">
                <label className="min-w-0 flex-1 basis-48">
                  <span className="mb-1 block text-xs font-semibold text-muted">{tp.name}</span>
                  <input dir="auto" className="input w-full" maxLength={150} value={name} disabled={making !== null} onChange={(e) => setName(e.target.value)} />
                </label>
                <button type="submit" disabled={busy} className="btn-primary grow justify-center py-3 tabular-nums sm:grow-0">
                  {making === null ? <FilePdf size={20} aria-hidden /> : <LoaderCircle size={20} aria-hidden className="motion-safe:animate-spin" />}
                  <span role="status">{making === null ? tp.make : fill(tp.making, { n: making, total: pages.length })}</span>
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}

function AddTile({ icon: Icon, label, onClick }: { icon: IconType; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line p-2 text-center text-xs font-semibold text-ink outline-none transition-colors hover:border-blue/50 hover:bg-blue-pale/50 focus-visible:ring-2 focus-visible:ring-blue">
      <Icon size={24} aria-hidden className="text-blue" />{label}
    </button>
  );
}

const percent = (n: number) => `${n * 100}%`;

/** One page's photo, with a handle on each corner of the paper, and what else can be done to the page. */
function Adjust({ page, first, last, onCorners, onTurn, onShift, onDrop, onDone }: {
  page: Page; first: boolean; last: boolean;
  onCorners: (c: Corners) => void; onTurn: () => Promise<void>; onShift: (by: number) => void; onDrop: () => void; onDone: () => void;
}) {
  const { t } = useI18n();
  const tp = t.pdf;
  const [url, setUrl] = useState<string | null>(null);
  const [corners, setCorners] = useState(page.corners);
  const [held, setHeld] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(page.found ? null : tp.notFound);
  const [working, setWorking] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const made = URL.createObjectURL(page.photo);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [page.photo]);
  useEffect(() => setCorners(page.corners), [page.corners]);

  const moved = (i: number, x: number, y: number): Corners => {
    const to = corners.map((c, k) => (k === i ? { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) } : c)) as Corners;
    return sound(to) ? to : corners;
  };
  const drag = (i: number, e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setCorners(moved(i, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
  };
  const release = () => {
    if (held === null) return;
    setHeld(null);
    setNote(null);
    onCorners(corners);
  };
  const set = (c: Corners) => { setCorners(c); onCorners(c); };
  const doing = (work: () => Promise<void>) => async () => {
    setWorking(true);
    try {
      await work();
    } finally {
      setWorking(false);
    }
  };
  const point = held === null ? null : corners[held]!;

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col bg-[#16171b] text-white">
        <p role="status" className="px-4 pb-1 pt-3 text-center text-sm text-white/85">{note ?? tp.drag}</p>
        {/* The photo as large as fits; the handles are placed on it by its own width and height, the same way in every language. */}
        <div dir="ltr" className="relative min-h-0 flex-1 [container-type:size]">
          <div className="absolute inset-7 grid place-items-center">
            <div ref={box} className="relative touch-none select-none" style={{ aspectRatio: `${page.width} / ${page.height}`, width: `min(100cqw - 3.5rem, (100cqh - 3.5rem) * ${page.width / page.height})` }}>
              {url && <img src={url} alt="" draggable={false} className="size-full rounded-sm" />}
              <svg aria-hidden viewBox="0 0 1 1" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full overflow-visible">
                <path fillRule="evenodd" d={`M0 0H1V1H0Z M${corners.map((c) => `${c.x} ${c.y}`).join('L')}Z`} fill="rgb(0 0 0 / 0.45)" />
                <path d={`M${corners.map((c) => `${c.x} ${c.y}`).join('L')}Z`} fill="none" stroke="#5b9bff" strokeWidth={3} vectorEffect="non-scaling-stroke" />
              </svg>
              {corners.map((c, i) => (
                <button
                  key={i} type="button" aria-label={tp.corners[i]} disabled={working}
                  onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.focus({ preventScroll: true }); setHeld(i); }}
                  onPointerMove={(e) => { if (held === i) drag(i, e); }}
                  onPointerUp={release} onPointerCancel={release}
                  onKeyDown={(e) => {
                    const step = e.shiftKey ? 0.05 : 0.01;
                    const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
                    if (!by) return;
                    e.preventDefault();
                    set(moved(i, c.x + by[0], c.y + by[1]));
                  }}
                  className="group absolute grid size-12 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full outline-none"
                  style={{ left: percent(c.x), top: percent(c.y) }}
                >
                  <span className={`block size-6 rounded-full border-[3px] border-white bg-[#2f6bff] shadow-[0_1px_6px_rgb(0_0_0/0.6)] transition-transform group-focus-visible:ring-4 group-focus-visible:ring-white/50 ${held === i ? 'scale-75 opacity-60' : ''}`} />
                </button>
              ))}
              {/* What is under the finger, larger, in the corner away from it. */}
              {point && url && (
                <span aria-hidden className={`pointer-events-none absolute top-0 size-28 overflow-hidden rounded-full border-[3px] border-white bg-black shadow-xl ${point.x < 0.5 ? 'right-0' : 'left-0'}`}>
                  <span className="absolute left-1/2 top-1/2" style={{ width: (box.current?.clientWidth ?? 0) * 2.5, height: (box.current?.clientHeight ?? 0) * 2.5, transform: `translate(${-point.x * 100}%, ${-point.y * 100}%)`, backgroundImage: `url(${url})`, backgroundSize: '100% 100%' }} />
                  <span className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-[#5b9bff]/80" />
                  <span className="absolute left-0 top-1/2 h-0.5 w-full -translate-y-1/2 bg-[#5b9bff]/80" />
                </span>
              )}
              {working && <span role="status" aria-label={t.common.loading} className="absolute inset-0 grid place-items-center bg-black/40"><LoaderCircle size={30} aria-hidden className="motion-safe:animate-spin" /></span>}
            </div>
          </div>
        </div>
      </div>
      <div className="border-t border-line bg-surface-solid px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
        <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
          <Act icon={Scan} label={tp.find} disabled={working} onClick={doing(async () => { const c = await findAgain(page); setNote(c ? null : tp.notFound); set(c ?? WHOLE); })} />
          <Act icon={Expand} label={tp.whole} disabled={working} onClick={() => { setNote(null); set(WHOLE); }} />
          <Act icon={RotateCw} label={tp.rotate} disabled={working} onClick={doing(onTurn)} />
          <Act icon={ArrowLeft} flip label={tp.earlier} disabled={working || first} onClick={() => onShift(-1)} />
          <Act icon={ArrowRight} flip label={tp.later} disabled={working || last} onClick={() => onShift(1)} />
          <Act icon={Trash2} label={t.common.delete} danger disabled={working} onClick={onDrop} />
        </div>
        <button type="button" onClick={onDone} disabled={working} className="btn-primary mt-2 w-full justify-center py-3"><Check size={20} aria-hidden />{t.common.done}</button>
      </div>
    </>
  );
}

function Act({ icon: Icon, label, onClick, disabled, danger = false, flip = false }: { icon: IconType; label: string; onClick: () => void; disabled: boolean; danger?: boolean; flip?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`flex min-w-0 flex-col items-center gap-1 rounded-xl px-1 py-2 text-center text-xs font-semibold leading-tight outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue/50 disabled:opacity-35 ${danger ? 'text-error hover:bg-error/10' : 'text-ink hover:bg-bg-subtle'}`}>
      <Icon size={21} aria-hidden className={flip ? 'rtl:-scale-x-100' : ''} />{label}
    </button>
  );
}
