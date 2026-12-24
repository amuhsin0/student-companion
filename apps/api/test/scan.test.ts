import path from 'node:path';
import { extractText, getDocumentProxy } from 'unpdf';
import { describe, expect, it } from 'vitest';

// Photos to one PDF: finding the paper in a photo, making it straight, taking the shadows out (apps/web/lib/scan.ts) and the PDF
// itself (apps/web/lib/pdf.ts).

/* eslint-disable @typescript-eslint/no-explicit-any */
const web = (file: string): Promise<any> => import(/* @vite-ignore */ path.resolve(import.meta.dirname, `../../web/lib/${file}.ts`).replaceAll('\\', '/'));
type Dot = [number, number, number];
interface Picture { data: Uint8ClampedArray; width: number; height: number }
const draw = (width: number, height: number, dot: (x: number, y: number) => Dot): Picture => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o += 4) data.set([...dot(x / width, y / height), 255], o);
  return { data, width, height };
};
const at = (p: Picture, x: number, y: number) => [...p.data.subarray((Math.floor(y * p.height) * p.width + Math.floor(x * p.width)) * 4).subarray(0, 3)] as Dot;

/** Whether a point is inside these corners, going round clockwise. */
const inside = (c: [number, number][], x: number, y: number) => c.every(([ax, ay], i) => {
  const [bx, by] = c[(i + 1) % 4]!;
  return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
});
const TILTED: [number, number][] = [[0.2, 0.1], [0.78, 0.16], [0.86, 0.93], [0.1, 0.88]];
const DESK: Dot = [92, 62, 40];
const PAPER: Dot = [244, 240, 230];
const lit = (c: Dot, k: number) => c.map((v) => v * k) as Dot;
/** Lines of writing. */
const written = (y: number) => Math.floor(y * 60) % 4 === 0;

describe('finding the paper', () => {
  const near = (found: { x: number; y: number }[] | null, by = 0.035) => {
    expect(found).not.toBeNull();
    found!.forEach((p, i) => {
      expect(Math.abs(p.x - TILTED[i]![0])).toBeLessThan(by);
      expect(Math.abs(p.y - TILTED[i]![1])).toBeLessThan(by);
    });
  };

  it('finds a tilted sheet on a table, in even light, in a dim room, beside a lamp and half in the sun', async () => {
    const { findPage } = await web('scan');
    const photo = (light: (x: number, y: number) => number) => draw(180, 240, (x, y) => lit(inside(TILTED, x, y) ? (written(y) && x < 0.7 ? lit(PAPER, 0.75) : PAPER) : DESK, light(x, y)));
    near(findPage(photo(() => 1)));
    near(findPage(photo(() => 0.35)));
    near(findPage(photo((x) => 1 - 0.6 * x)));
    near(findPage(photo((x) => (x > 0.5 ? 0.45 : 1))));
  });

  it('cuts where the paper ends: no strip of the table is left, and hardly any paper is lost', async () => {
    const { findPage, straighten } = await web('scan');
    const leaning: [number, number][] = [[0.3, 0.06], [0.74, 0.2], [0.6, 0.95], [0.16, 0.78]];
    for (const corners of [TILTED, leaning]) {
      const found = findPage(draw(240, 180, (x, y) => (inside(corners, x, y) ? PAPER : DESK)));
      found!.forEach((p: { x: number; y: number }, i: number) => {
        expect(Math.abs(p.x - corners[i]![0])).toBeLessThan(0.015);
        expect(Math.abs(p.y - corners[i]![1])).toBeLessThan(0.015);
      });
      const page = straighten(draw(1200, 900, (x, y) => (inside(corners, x, y) ? PAPER : DESK)), found, 300, 400);
      const edges = Array.from({ length: 97 }, (_, i) => 0.015 + i / 100).flatMap((k) => [at(page, k, 0.001), at(page, k, 0.999), at(page, 0.001, k), at(page, 0.999, k)]);
      expect(edges.filter((d) => d[0] < 200)).toEqual([]);
    }
  });

  it('leaves the photo whole when there is no edge to be sure of', async () => {
    const { findPage } = await web('scan');
    // The paper fills the photo; with a shadow across it; white paper on a white table; a dark board; nothing at all.
    expect(findPage(draw(180, 240, (_x, y) => (written(y) ? lit(PAPER, 0.6) : PAPER)))).toBeNull();
    expect(findPage(draw(180, 240, (x) => lit(PAPER, x > 0.55 ? 0.5 : 1)))).toBeNull();
    expect(findPage(draw(180, 240, (x, y) => (inside(TILTED, x, y) ? PAPER : lit(PAPER, 0.93))))).toBeNull();
    expect(findPage(draw(240, 180, (_x, y) => (written(y) ? [230, 235, 230] : [36, 68, 58])))).toBeNull();
    expect(findPage(draw(180, 240, () => [0, 0, 0]))).toBeNull();
  });
});

describe('making the page', () => {
  it('straightens what is inside the corners', async () => {
    const { straighten, pageSize } = await web('scan');
    const colours: Dot[] = [[200, 0, 0], [0, 200, 0], [0, 0, 200], [200, 200, 0]];
    const middle = [TILTED.reduce((s, p) => s + p[0], 0) / 4, TILTED.reduce((s, p) => s + p[1], 0) / 4] as const;
    // Each corner of the sheet has a colour of its own.
    const photo = draw(300, 400, (x, y) => (inside(TILTED, x, y) ? colours[y < middle[1] ? (x < middle[0] ? 0 : 1) : x < middle[0] ? 3 : 2]! : [255, 255, 255]));
    const corners = TILTED.map(([x, y]) => ({ x, y }));
    const { width, height } = pageSize(corners, 300, 400, 200);
    expect(Math.max(width, height)).toBeLessThanOrEqual(200);
    // About the shape of A4: exactly that.
    expect(height / width).toBeCloseTo(Math.SQRT2, 1);
    const page = straighten(photo, corners, width, height);
    expect(page.data).toHaveLength(width * height * 4);
    ([[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]] as const).forEach(([x, y], i) => expect(at(page, x, y)).toEqual(colours[i]));
  });

  it('knows corners that make no page', async () => {
    const { sound, WHOLE } = await web('scan');
    expect(sound(WHOLE)).toBe(true);
    expect(sound([WHOLE[1], WHOLE[0], WHOLE[2], WHOLE[3]])).toBe(false);
    expect(sound([WHOLE[0], WHOLE[0], WHOLE[2], WHOLE[3]])).toBe(false);
  });

  it('makes the paper white, keeps the ink and its colour, and takes the shadow away', async () => {
    const { tidy } = await web('scan');
    const ink = (x: number, y: number): Dot => (y > 0.3 && y < 0.32 ? [40, 40, 44] : y > 0.6 && y < 0.62 ? [190, 40, 40] : x < 0 ? PAPER : PAPER);
    const photo = () => draw(400, 560, (x, y) => lit(ink(x, y), 1 - 0.55 * x));
    const clean = tidy(photo(), 'clean');
    for (const x of [0.05, 0.5, 0.95]) {
      for (const y of [0.1, 0.45, 0.9]) expect(Math.min(...at(clean, x, y))).toBeGreaterThan(245);
      expect(Math.max(...at(clean, x, 0.31))).toBeLessThan(70);
      const [r, g, b] = at(clean, x, 0.61);
      expect(r).toBeGreaterThan(150);
      expect(Math.max(g, b)).toBeLessThan(80);
    }
    const black = tidy(photo(), 'ink');
    expect(at(black, 0.9, 0.1)).toEqual([255, 255, 255]);
    expect(at(black, 0.9, 0.31)).toEqual([0, 0, 0]);
    const same = photo();
    expect(tidy(same, 'photo')).toBe(same);
  });

  it('turns chalk on a dark board into ink on paper, but not a dim page of writing', async () => {
    const { tidy } = await web('scan');
    const chalk = tidy(draw(560, 400, (_x, y) => (y > 0.5 && y < 0.52 ? [225, 230, 225] : [36, 66, 56])), 'clean');
    expect(Math.min(...at(chalk, 0.5, 0.2))).toBeGreaterThan(240);
    expect(Math.max(...at(chalk, 0.5, 0.51))).toBeLessThan(90);
    const dim = tidy(draw(400, 560, (_x, y) => lit(y > 0.5 && y < 0.52 ? [40, 40, 44] : PAPER, 0.35)), 'clean');
    expect(Math.min(...at(dim, 0.5, 0.2))).toBeGreaterThan(240);
    expect(Math.max(...at(dim, 0.5, 0.51))).toBeLessThan(90);
  });
});

describe('the PDF', () => {
  /** The smallest JPEG there is: one grey dot. */
  const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64');

  it('has a page for each photo, the wide ones on their side, and its title in any script', async () => {
    const { photosPdf } = await web('pdf');
    const page = (width: number, height: number) => ({ jpeg: new Blob([JPEG]), width, height });
    const blob: Blob = photosPdf([page(1400, 1980), page(1980, 1400), page(1000, 1000)], 'دارەی ئەلیکترۆنی · Homework (3)', new Date('2026-12-24T20:15:00Z'));
    expect(blob.type).toBe('application/pdf');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const text = Buffer.from(bytes).toString('latin1');
    // The table at the end says where each object starts.
    const table = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(table, table + 4)).toBe('xref');
    [...text.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].forEach((m, i) => expect(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
    expect(text.split(JPEG.toString('latin1'))).toHaveLength(4);

    const doc = await getDocumentProxy(bytes);
    expect(doc.numPages).toBe(3);
    const sizes = await Promise.all([1, 2, 3].map(async (n) => (await doc.getPage(n)).view.map(Math.round)));
    expect(sizes).toEqual([[0, 0, 595, 842], [0, 0, 842, 595], [0, 0, 595, 842]]);
    expect((await doc.getMetadata()).info).toMatchObject({ Title: 'دارەی ئەلیکترۆنی · Homework (3)', Producer: 'ZANORA', CreationDate: 'D:20261224201500Z' });
    expect((await extractText(doc)).totalPages).toBe(3);
  });
});
