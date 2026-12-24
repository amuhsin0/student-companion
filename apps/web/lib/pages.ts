'use client';

// The pages of a PDF being made from photos (components/pdf-maker.tsx): each photo is kept as a JPEG, with where the paper is in it,
// and drawn as a page when it is needed. The sums are in lib/scan.ts, done by a worker of their own.
import { decode, fail, sizeOf, toBase64 } from './photo';
import { photosPdf, type PdfPage } from './pdf';
import { findPage, pageSize, scan, WHOLE, type Corners, type Look, type Picture, type ScanJob } from './scan';

/** The most pages one PDF takes, and the most the server keeps (packages/schemas/src/files.ts). */
export const MAX_PAGES = 40;
const MAX_BYTES = 30 * 1024 * 1024;

export interface Source { photo: Blob; width: number; height: number; corners: Corners; /** Whether the paper's edges were found. */ found: boolean }

/** The longest side a photo is kept at, and the small copy its page is looked for in. */
const KEPT = 2600;
const LOOKED_AT = 240;

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.imageSmoothingQuality = 'high';
  return { canvas, c };
}
function pixels(picture: CanvasImageSource, width: number, height: number): Picture {
  const { canvas, c } = canvasOf(width, height);
  c.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return { data: c.getImageData(0, 0, canvas.width, canvas.height).data as Picture['data'], width: canvas.width, height: canvas.height };
}
async function jpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
  if (!blob) throw fail('Choose a photo (JPG, PNG, WebP, GIF or HEIC)');
  return blob;
}
const close = (p: ImageBitmap | HTMLImageElement) => { if ('close' in p) p.close(); };

const lookFor = (picture: CanvasImageSource, width: number, height: number) => {
  const k = LOOKED_AT / Math.max(width, height);
  return findPage(pixels(picture, width * k, height * k));
};

/** Makes a page of a photo: kept no larger than a page needs, with the paper looked for in it. */
export async function photoPage(file: Blob): Promise<Source> {
  const picture = await decode(file);
  try {
    const { w, h } = sizeOf(picture);
    const k = Math.min(1, KEPT / Math.max(w, h));
    const { canvas, c } = canvasOf(w * k, h * k);
    c.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const corners = lookFor(canvas, canvas.width, canvas.height);
    return { photo: await jpeg(canvas, 0.9), width: canvas.width, height: canvas.height, corners: corners ?? WHOLE, found: !!corners };
  } finally {
    close(picture);
  }
}

/** Looks for the paper again. Null when its edges cannot be found. */
export async function findAgain(s: Source): Promise<Corners | null> {
  const picture = await decode(s.photo);
  try {
    return lookFor(picture, s.width, s.height);
  } finally {
    close(picture);
  }
}

/** The photo a quarter turn clockwise, its corners with it. */
export async function turned(s: Source): Promise<Source> {
  const picture = await decode(s.photo);
  try {
    const { canvas, c } = canvasOf(s.height, s.width);
    c.translate(canvas.width, 0);
    c.rotate(Math.PI / 2);
    c.drawImage(picture, 0, 0);
    const at = (p: Corners[number]) => ({ x: 1 - p.y, y: p.x });
    const [a, b, d, e] = s.corners;
    return { ...s, photo: await jpeg(canvas, 0.92), width: canvas.width, height: canvas.height, corners: [at(e), at(a), at(b), at(d)] };
  } finally {
    close(picture);
  }
}

let worker: Worker | null = null;
/** This browser starts no worker (or its code was never kept for offline): the sums are done here instead. */
let noWorker = false;
let last = 0;
const jobs = new Map<number, { job: ScanJob; done: (p: Picture) => void }>();
/** How long a page may take the worker before it is given up on. The slowest phones need a few seconds. */
const PATIENCE = 20_000;

/** The worker does not work here: what it was given is done here, and so is everything after. */
function giveUp() {
  noWorker = true;
  worker?.terminate();
  worker = null;
  const left = [...jobs.values()];
  jobs.clear();
  for (const { job, done } of left) done(scan(job));
}

function work(job: ScanJob): Promise<Picture> {
  if (!worker && !noWorker) {
    try {
      const started = new Worker(new URL('./scan-worker.ts', import.meta.url), { type: 'module' });
      started.onmessage = (e: MessageEvent<{ id: number; page: Picture }>) => {
        const asked = jobs.get(e.data.id);
        jobs.delete(e.data.id);
        asked?.done(e.data.page);
      };
      started.onerror = (e) => {
        e.preventDefault();
        giveUp();
      };
      worker = started;
    } catch {
      noWorker = true;
    }
  }
  const to = worker;
  if (!to) return Promise.resolve(scan(job));
  return new Promise((done) => {
    const id = ++last;
    jobs.set(id, { job, done });
    to.postMessage({ id, job });
    setTimeout(() => { if (jobs.has(id)) giveUp(); }, PATIENCE);
  });
}
/** No more pages for now: the worker goes. */
export function restWorker() {
  if (jobs.size) return;
  worker?.terminate();
  worker = null;
}

/** Draws a page, straight and in this look, no longer than `longest` dots. */
export async function drawPage(s: Source, look: Look, longest: number, quality: number): Promise<PdfPage> {
  const picture = await decode(s.photo);
  let from: Picture;
  try {
    // A small page is drawn from a small copy: quicker, and smoother than leaving dots out.
    const full = pageSize(s.corners, s.width, s.height, Infinity);
    const k = Math.min(1, (longest * 1.25) / Math.max(full.width, full.height));
    from = pixels(picture, s.width * k, s.height * k);
  } finally {
    close(picture);
  }
  const { width, height } = pageSize(s.corners, from.width, from.height, longest);
  const page = await work({ from, corners: s.corners, width, height, look });
  const { canvas, c } = canvasOf(width, height);
  c.putImageData(new ImageData(page.data, width, height), 0, 0);
  return { jpeg: await jpeg(canvas, quality), width, height };
}

/** Sharp enough to read and to print, and small enough for a slow connection. Smaller only if the whole would not fit. */
const SIZES = [[2000, 0.76], [1600, 0.62], [1250, 0.5]] as const;

/** The PDF of these pages, with a small picture of its first. `onPage`: the page it is at, from 1. */
export async function makePdf(pages: Source[], look: Look, title: string, onPage: (n: number) => void): Promise<{ blob: Blob; thumb: string | null }> {
  let blob: Blob | null = null;
  for (const [longest, quality] of SIZES) {
    const out: PdfPage[] = [];
    let size = 0;
    for (const [i, p] of pages.entries()) {
      onPage(i + 1);
      const page = await drawPage(p, look, longest, quality);
      out.push(page);
      size += page.jpeg.size + 1000;
      if (size > MAX_BYTES) break;
    }
    if (size > MAX_BYTES) continue;
    blob = photosPdf(out, title);
    break;
  }
  if (!blob) throw fail('PDFs can be up to 30 MB');
  const thumb = await toBase64((await drawPage(pages[0]!, look, 360, 0.7)).jpeg);
  return { blob, thumb: thumb.length <= 60_000 ? thumb : await toBase64((await drawPage(pages[0]!, look, 240, 0.5)).jpeg) };
}
