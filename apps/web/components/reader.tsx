'use client';

// Reads a course material inside the app: a PDF page by page (drawn with Mozilla's PDF.js, the reader in Firefox), or a
// text file as text. Only the pages near the screen are drawn, so a long book does not fill a phone's memory, and the
// page last read is remembered on this device. Pinch with two fingers (or Ctrl + mouse wheel) to zoom; a double tap
// zooms in there and back.
import { Download, LoaderCircle, Minus, Plus, X } from '@/components/icons';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type TouchEvent } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { saveToDevice } from '@/lib/files';
import { useI18n } from './i18n-provider';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
/** What the − and + buttons go through. */
const STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const GAP = 12;
const PAGES_KEY = 'zanora-reader-pages';
/** A page is never drawn larger than this: phones refuse very large pictures. Larger pages are drawn smaller and stretched. */
const MAX_PIXELS = 8_000_000;

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
const nextStep = (z: number, up: boolean) =>
  up ? (STEPS.find((s) => s > z + 0.01) ?? MAX_ZOOM) : ([...STEPS].reverse().find((s) => s < z - 0.01) ?? MIN_ZOOM);

let worker: Worker | null = null;
/** Fails if the worker could not start (for example offline, before its code was ever kept on this device). */
let workerFailed: Promise<never> = new Promise<never>(() => {});
/** PDF.js and its worker, loaded only the first time a PDF is opened. */
async function pdfjs() {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (!worker) {
    const started = new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url), { type: 'module' });
    worker = started;
    workerFailed = new Promise<never>((_, reject) => {
      started.addEventListener('error', (e) => {
        e.preventDefault();
        started.terminate();
        // The next PDF starts a new worker.
        if (worker === started) {
          worker = null;
          lib.GlobalWorkerOptions.workerPort = null;
        }
        reject(new Error('The PDF worker did not start'));
      }, { once: true });
    });
    workerFailed.catch(() => {});
    lib.GlobalWorkerOptions.workerPort = started;
  }
  return lib;
}
/** Loads the reader and starts its worker ahead of time (so they are also kept for offline use), without opening anything. */
export const prepareReader = () => { void pdfjs().catch(() => {}); };

function lastPage(id: string): number {
  try {
    return (JSON.parse(localStorage.getItem(PAGES_KEY) ?? '{}') as Record<string, number>)[id] ?? 1;
  } catch {
    return 1;
  }
}
function rememberPage(id: string, page: number) {
  try {
    const all = JSON.parse(localStorage.getItem(PAGES_KEY) ?? '{}') as Record<string, number>;
    delete all[id];
    // The 60 read last.
    const kept = Object.entries(all).slice(-59);
    localStorage.setItem(PAGES_KEY, JSON.stringify(Object.fromEntries([...kept, [id, page]])));
  } catch { /* Not remembered. */ }
}

export function Reader({ id, title, filename, pdf, at, load, onClose }: {
  /** The material's id, to remember the page. */
  id: string;
  title: string;
  filename: string;
  pdf: boolean;
  /** The page to open it at; the one read last when not given. */
  at?: number;
  /** Gets the file, telling how far the download is (0 to 1). */
  load: (onProgress: (share: number) => void) => Promise<Blob>;
  onClose: () => void;
}) {
  const { t, fill, err } = useI18n();
  const tr = t.reader;
  const dialog = useRef<HTMLDialogElement>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [share, setShare] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  // A page typed in, to go to (a new object each time, so the same page can be asked for again).
  const [jump, setJump] = useState<{ n: number } | null>(null);
  // Zooms keeping the middle of the screen in place (set by the pages).
  const zoomTo = useRef<((z: number) => void) | null>(null);

  useEffect(() => { dialog.current?.showModal(); }, []);

  // The file, then the document in it.
  useEffect(() => {
    let gone = false;
    let got: Blob | null = null;
    let task: PDFDocumentLoadingTask | null = null;
    (async () => {
      try {
        got = await load((s) => !gone && setShare(s));
        if (gone) return;
        setBlob(got);
        if (!pdf) return setText(await got.text());
        const lib = await pdfjs();
        task = lib.getDocument({ data: new Uint8Array(await got.arrayBuffer()), useWasm: false, verbosity: 0 });
        const opened = await Promise.race([task.promise, workerFailed]);
        if (!gone) setDoc(opened);
      } catch (e) {
        if (gone) return;
        // Not downloaded: say why. Downloaded but not readable here: it can still be saved and opened in another app.
        setError(!got ? err(e) : (e as Error)?.name === 'PasswordException' ? tr.locked : tr.cannotRead);
      }
    })();
    return () => {
      gone = true;
      void task?.destroy();
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => { if (blob) void saveToDevice(blob, filename); };
  const count = doc?.numPages ?? 0;

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClose={onClose}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-[#16171b] p-0 text-white backdrop:bg-black/80"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-1 border-b border-white/10 bg-[#16171b] p-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <Tool icon={X} label={t.common.close} onClick={onClose} />
          <h2 dir="auto" className="min-w-0 flex-1 truncate px-1 text-sm font-semibold">{title}</h2>
          {doc && (
            <>
              <PageBox page={page} count={count} label={tr.page} onGo={(n) => setJump({ n })} />
              <Tool icon={Minus} label={tr.zoomOut} disabled={zoom <= MIN_ZOOM + 0.001} onClick={() => zoomTo.current?.(nextStep(zoom, false))} />
              <Tool icon={Plus} label={tr.zoomIn} disabled={zoom >= MAX_ZOOM - 0.001} onClick={() => zoomTo.current?.(nextStep(zoom, true))} />
            </>
          )}
          <Tool icon={Download} label={t.files.saveToDevice} disabled={!blob} onClick={save} />
        </div>

        {error ? (
          <div className="grid flex-1 place-items-center p-6">
            <div className="max-w-sm text-center">
              <p role="alert" className="text-sm text-white/90">{error}</p>
              {blob && <button type="button" onClick={save} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#16171b]"><Download size={19} aria-hidden />{t.files.saveToDevice}</button>}
            </div>
          </div>
        ) : doc ? (
          <Pages doc={doc} id={id} at={at} label={tr.page} zoom={zoom} onZoom={setZoom} control={zoomTo} jump={jump} onPage={setPage} />
        ) : text !== null ? (
          <div tabIndex={0} className="min-h-0 flex-1 overflow-auto overscroll-contain p-3 outline-none sm:p-6">
            <pre dir="auto" className="mx-auto max-w-3xl whitespace-pre-wrap break-words rounded-xl bg-white p-5 font-sans text-[15px] leading-relaxed text-[#1c1d21] shadow-lg sm:p-8">{text}</pre>
          </div>
        ) : (
          <div role="status" className="grid flex-1 place-items-center">
            <div className="flex flex-col items-center gap-3 text-sm text-white/80">
              <LoaderCircle size={26} aria-hidden className="motion-safe:animate-spin" />
              {blob ? tr.opening : share > 0 ? fill(tr.downloading, { n: Math.round(share * 100) }) : t.common.loading}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

function Tool({ icon: Icon, label, onClick, disabled }: { icon: typeof X; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="grid size-9 shrink-0 place-items-center rounded-xl text-white/90 outline-none transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-35">
      <Icon size={21} aria-hidden />
    </button>
  );
}

/** "3 / 25": the page on screen. Typing another number goes there. */
function PageBox({ page, count, label, onGo }: { page: number; count: number; label: string; onGo: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const go = () => {
    const n = Number(typed);
    setTyped(null);
    if (typed && Number.isInteger(n) && n >= 1 && n <= count) onGo(n);
  };
  return (
    <label dir="ltr" className="flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-1.5 py-1 text-xs font-semibold tabular-nums">
      <span className="sr-only">{label}</span>
      <input
        inputMode="numeric" value={typed ?? String(page)} onChange={(e) => setTyped(e.target.value.replace(/\D/g, '').slice(0, 5))}
        onFocus={(e) => e.currentTarget.select()} onBlur={go} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
        style={{ width: `${Math.max(1, String(count).length) + 0.6}ch` }}
        className="rounded bg-transparent text-center outline-none focus:bg-white/15"
      />
      <span className="text-white/60">/ {count}</span>
    </label>
  );
}

/** A point of a page (fx, fy: 0 to 1 across and down it), and the point of the screen it is under (x, y: in the box). */
interface Anchor { page: number; fx: number; fy: number; x: number; y: number }

/**
 * The pages, one under another, as wide as the screen at zoom 1. Each page's place is kept from the first page's shape
 * until it is drawn, so scrolling does not jump. After any change of size the reader is at the same place: the point zoomed
 * at stays under the fingers (or the middle of the screen), and otherwise the top of the screen stays on the same line of
 * the same page. `jump`: a page typed in, to go to.
 */
function Pages({ doc, id, at, label, zoom, onZoom, control, jump, onPage }: {
  doc: PDFDocumentProxy;
  id: string;
  at?: number;
  label: string;
  zoom: number;
  onZoom: (z: number) => void;
  control: MutableRefObject<((z: number) => void) | null>;
  jump: { n: number } | null;
  onPage: (n: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  const [ratios, setRatios] = useState<number[] | null>(null);
  const [near, setNear] = useState<ReadonlySet<number>>(new Set([1]));
  const pages = useRef<(HTMLDivElement | null)[]>([]);
  // The top of the screen: a page, and how far down it (0 to 1). Starts at the page asked for, or the one read last time.
  const place = useRef({ page: Math.min(at ?? lastPage(id), doc.numPages), part: 0 });
  // The page shown in "3 / 25".
  const shown = useRef(0);
  // Where to be after the next change of size, when zooming.
  const anchor = useRef<Anchor | null>(null);
  // A pinch (or Ctrl + wheel) going on: the pages are only stretched as a picture until it ends, then drawn again.
  const gesture = useRef<{ at: Anchor; scale: number; x: number; y: number } | null>(null);
  const pinch = useRef(0);
  const tap = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);

  // Every page starts with the first page's shape.
  useEffect(() => {
    let gone = false;
    void doc.getPage(1).then((p) => {
      const v = p.getViewport({ scale: 1 });
      if (!gone) setRatios(Array.from({ length: doc.numPages }, () => v.height / v.width));
    }).catch(() => {});
    return () => { gone = true; };
  }, [doc]);

  // The width that fits the screen (at most that of a large page, on a computer).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setFit(Math.max(0, Math.min(el.clientWidth - 24, 900)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    el.focus({ preventScroll: true });
    return () => watch.disconnect();
  }, []);

  const width = Math.round(fit * zoom);

  /** The page at a height of the pages (the last one starting above it). */
  const pageAt = (y: number) => {
    let lo = 0;
    let hi = pages.current.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if ((pages.current[mid]?.offsetTop ?? 0) <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  /** The point of a page under a point of the box. */
  const pointAt = (x: number, y: number): Anchor | null => {
    const el = box.current;
    if (!el || !pages.current.length) return null;
    const cx = el.scrollLeft + x;
    const cy = el.scrollTop + y;
    const n = pageAt(cy);
    const p = pages.current[n - 1];
    if (!p) return null;
    return { page: n, fx: (cx - p.offsetLeft) / Math.max(1, p.offsetWidth), fy: (cy - p.offsetTop) / Math.max(1, p.offsetHeight), x, y };
  };

  /** Notes where the reader is, after any scroll. */
  const note = () => {
    const el = box.current;
    if (!el || !pages.current.length) return;
    const top = el.scrollTop + GAP;
    const n = pageAt(top);
    const p = pages.current[n - 1];
    if (!p) return;
    place.current = { page: n, part: Math.max(0, (top - p.offsetTop) / Math.max(1, p.offsetHeight)) };
    // The page shown: the one that fills most of the screen (the first, if several are whole); at the end, the last one.
    let best = n;
    const bottom = el.scrollTop + el.clientHeight;
    if (bottom >= el.scrollHeight - 2) best = pages.current.length;
    else {
      let most = -1;
      for (let i = pageAt(el.scrollTop) - 1; i < pages.current.length; i++) {
        const q = pages.current[i];
        if (!q || q.offsetTop >= bottom) break;
        const seen = Math.min(q.offsetTop + q.offsetHeight, bottom) - Math.max(q.offsetTop, el.scrollTop);
        if (seen > most + 1) {
          most = seen;
          best = i + 1;
        }
      }
    }
    if (best !== shown.current) {
      shown.current = best;
      onPage(best);
      rememberPage(id, best);
    }
  };

  // After any change of size: back to the same place.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !width || !ratios) return;
    const a = anchor.current;
    anchor.current = null;
    if (wrap.current) wrap.current.style.transform = '';
    const p = pages.current[(a?.page ?? place.current.page) - 1];
    if (p && a) {
      el.scrollTop = p.offsetTop + a.fy * p.offsetHeight - a.y;
      el.scrollLeft = p.offsetLeft + a.fx * p.offsetWidth - a.x;
    } else if (p) {
      el.scrollTop = p.offsetTop - GAP + place.current.part * p.offsetHeight;
    }
    note();
  }, [width, ratios]); // eslint-disable-line react-hooks/exhaustive-deps

  // Going to a page typed in.
  useEffect(() => {
    if (!jump) return;
    const el = box.current;
    const p = pages.current[jump.n - 1];
    if (!el || !p) return;
    el.scrollTop = p.offsetTop - GAP;
    note();
  }, [jump]); // eslint-disable-line react-hooks/exhaustive-deps

  // Which pages are near the screen: only those are drawn.
  useEffect(() => {
    const el = box.current;
    if (!el || !ratios) return;
    const seen = new IntersectionObserver((entries) => {
      setNear((was) => {
        const next = new Set(was);
        for (const e of entries) {
          const n = Number((e.target as HTMLElement).dataset.page);
          if (e.isIntersecting) next.add(n);
          else next.delete(n);
        }
        return next;
      });
    }, { root: el, rootMargin: '100% 0px' });
    pages.current.forEach((p) => p && seen.observe(p));
    return () => seen.disconnect();
  }, [ratios, width]);

  /** Zooms, keeping a point of the screen (by default its middle) on the same point of the page. */
  const zoomAt = (z: number, x?: number, y?: number) => {
    const el = box.current;
    const next = clampZoom(z);
    if (!el || Math.round(fit * next) === width) return;
    anchor.current = pointAt(x ?? el.clientWidth / 2, y ?? el.clientHeight / 2);
    onZoom(next);
  };

  const startGesture = (clientX: number, clientY: number) => {
    const el = box.current;
    const w = wrap.current;
    if (!el || !w) return false;
    const r = el.getBoundingClientRect();
    const at = pointAt(clientX - r.left, clientY - r.top);
    if (!at) return false;
    const wr = w.getBoundingClientRect();
    w.style.transformOrigin = `${clientX - wr.left}px ${clientY - wr.top}px`;
    gesture.current = { at, scale: 1, x: at.x, y: at.y };
    return true;
  };
  const moveGesture = (scale: number, clientX?: number, clientY?: number) => {
    const g = gesture.current;
    const el = box.current;
    if (!g || !el || !wrap.current) return;
    g.scale = Math.min(MAX_ZOOM / zoom, Math.max(MIN_ZOOM / zoom, scale));
    wrap.current.style.transform = `scale(${g.scale})`;
    if (clientX !== undefined && clientY !== undefined) {
      const r = el.getBoundingClientRect();
      g.x = clientX - r.left;
      g.y = clientY - r.top;
    }
  };
  const endGesture = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const next = clampZoom(zoom * g.scale);
    if (Math.round(fit * next) === width) {
      if (wrap.current) wrap.current.style.transform = '';
      return;
    }
    // The stretched picture stays until the pages are laid out at the new size, in the same frame.
    anchor.current = { ...g.at, x: g.x, y: g.y };
    onZoom(next);
  };

  // The latest of these, for the listeners below.
  const latest = useRef({ startGesture, moveGesture, endGesture, zoomAt });
  latest.current = { startGesture, moveGesture, endGesture, zoomAt };
  useEffect(() => {
    control.current = (z) => latest.current.zoomAt(z);
    return () => { control.current = null; };
  }, [control]);

  // Ctrl + mouse wheel (and pinching on a laptop's touchpad) zooms the pages, not the whole app.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let timer = 0;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const l = latest.current;
      if (!gesture.current && !l.startGesture(e.clientX, e.clientY)) return;
      const d = Math.max(-50, Math.min(50, e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY));
      l.moveGesture((gesture.current?.scale ?? 1) * Math.exp(-d * 0.01), e.clientX, e.clientY);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => latest.current.endGesture(), 200);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', wheel);
      window.clearTimeout(timer);
    };
  }, []);

  const center = (e: TouchEvent) => {
    const a = e.touches[0]!;
    const b = e.touches[1]!;
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
  };
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      tap.current = null;
      const c = center(e);
      if (startGesture(c.x, c.y)) pinch.current = Math.max(1, c.d);
    } else if (e.touches.length === 1) {
      const f = e.touches[0]!;
      tap.current = { x: f.clientX, y: f.clientY, at: Date.now() };
    } else tap.current = null;
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 2 && gesture.current && pinch.current) {
      const c = center(e);
      moveGesture(c.d / pinch.current, c.x, c.y);
    } else if (tap.current && e.touches.length === 1) {
      const f = e.touches[0]!;
      if (Math.hypot(f.clientX - tap.current.x, f.clientY - tap.current.y) > 10) tap.current = null;
    }
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (gesture.current) {
      if (e.touches.length < 2) {
        pinch.current = 0;
        endGesture();
      }
      return;
    }
    // A double tap: from fitting the screen to twice as large there, and back.
    const s = tap.current;
    tap.current = null;
    if (!s || e.touches.length || Date.now() - s.at > 300) return;
    const last = lastTap.current;
    if (last && s.at - last.at < 350 && Math.hypot(s.x - last.x, s.y - last.y) < 30) {
      lastTap.current = null;
      const r = box.current?.getBoundingClientRect();
      if (r) zoomAt(zoom > 1.01 ? 1 : 2, s.x - r.left, s.y - r.top);
    } else lastTap.current = s;
  };

  const setRatio = useCallback((n: number, r: number) => {
    setRatios((all) => (all && Math.abs((all[n - 1] ?? r) - r) > 0.005 ? all.map((x, i) => (i === n - 1 ? r : x)) : all));
  }, []);

  return (
    <div
      ref={box} tabIndex={0} onScroll={note}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === '+' || e.key === '=') zoomAt(nextStep(zoom, true));
        else if (e.key === '-') zoomAt(nextStep(zoom, false));
        else if (e.key === '0') zoomAt(1);
        else return;
        e.preventDefault();
      }}
      // Two fingers zoom the pages here (handled above), not the whole app.
      style={{ touchAction: 'pan-x pan-y' }}
      className="relative min-h-0 flex-1 overflow-auto overscroll-contain outline-none"
    >
      {ratios && width > 0 && (
        <div ref={wrap} className="mx-auto flex flex-col items-center py-3" style={{ width: width + 24, gap: GAP }}>
          {ratios.map((r, i) => (
            <div
              key={i} ref={(el) => { pages.current[i] = el; }} data-page={i + 1}
              role="img" aria-label={`${label} ${i + 1}`}
              className="relative shrink-0 overflow-hidden rounded-sm bg-white shadow-lg"
              style={{ width, height: Math.round(width * r) }}
            >
              {near.has(i + 1) && <PdfPage doc={doc} n={i + 1} width={width} onRatio={setRatio} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** One page, drawn at the screen's sharpness. A new drawing takes the old one's place only once it is finished. */
function PdfPage({ doc, n, width, onRatio }: { doc: PDFDocumentProxy; n: number; width: number; onRatio: (n: number, r: number) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let task: RenderTask | null = null;
    let gone = false;
    void (async () => {
      try {
        const page = await doc.getPage(n);
        if (gone) return;
        const one = page.getViewport({ scale: 1 });
        onRatio(n, one.height / one.width);
        const sharp = Math.min(window.devicePixelRatio || 1, 3);
        let scale = (width / one.width) * sharp;
        const pixels = one.width * one.height * scale * scale;
        if (pixels > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / pixels);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.className = 'absolute inset-0 size-full';
        canvas.setAttribute('aria-hidden', 'true');
        task = page.render({ canvas, viewport });
        await task.promise;
        if (!gone) holder.current?.replaceChildren(canvas);
      } catch { /* Cancelled, or this page could not be drawn: it stays blank. */ }
    })();
    return () => {
      gone = true;
      task?.cancel();
    };
  }, [doc, n, width, onRatio]);
  return <div ref={holder} className="absolute inset-0" />;
}
