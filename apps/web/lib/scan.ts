// Turns a photo of a page or a board into something that reads like a scan, on this device: finds the paper in the photo, makes it
// straight, and takes the shadows out. Only sums over the picture's bytes (red, green, blue, opacity), so it runs anywhere.

export interface Point { x: number; y: number }
/** The four corners of the paper, from 0 to 1 across and down the photo: top left, top right, bottom right, bottom left as it is read. */
export type Corners = [Point, Point, Point, Point];
export interface Picture { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }
/** clean: white paper and the ink's own colours. ink: black on white. photo: as it was taken. */
export type Look = 'clean' | 'ink' | 'photo';

export const WHOLE: Corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
export const isWhole = (c: Corners) => c.every((p, i) => p.x === WHOLE[i]!.x && p.y === WHOLE[i]!.y);

const light = (d: Uint8ClampedArray, i: number) => (d[i]! * 77 + d[i + 1]! * 150 + d[i + 2]! * 29) >> 8;
const between = (n: number, least: number, most: number) => Math.min(most, Math.max(least, n));

/** Whether four corners go round clockwise without crossing: only then is there a page inside them. */
export function sound(c: Corners): boolean {
  return c.every((p, i) => {
    const q = c[(i + 1) % 4]!;
    const r = c[(i + 2) % 4]!;
    return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) > 1e-4;
  });
}

const area = (c: Corners) => Math.abs(c.reduce((sum, p, i) => sum + p.x * c[(i + 1) % 4]!.y - c[(i + 1) % 4]!.x * p.y, 0)) / 2;

/**
 * Looks for a sheet of paper that lies on something darker. Give it a small picture (about 240 dots long). Null when there is none to
 * be sure of, such as when the paper fills the photo: cutting off part of someone's homework is worse than leaving the table in.
 */
export function findPage({ data, width: w, height: h }: Picture): Corners | null {
  // Light and dark, a little blurred, so that lines of writing do not cut the paper in pieces.
  const n = w * h;
  const grey = new Float32Array(n);
  for (let i = 0; i < n; i++) grey[i] = light(data, i * 4);
  const soft = blur(blur(grey, w, h, 2), w, h, 2);
  // The brightness that parts the picture best in two (Otsu's way).
  const count = new Float64Array(256);
  for (let i = 0; i < n; i++) count[Math.round(soft[i]!)]!++;
  let total = 0;
  for (let v = 0; v < 256; v++) total += v * count[v]!;
  let below = 0;
  let sum = 0;
  let best = 0;
  let cut = 128;
  for (let v = 0; v < 255; v++) {
    below += count[v]!;
    sum += v * count[v]!;
    if (!below || below === n) continue;
    const apart = below * (n - below) * ((total - sum) / (n - below) - sum / below) ** 2;
    if (apart > best) [best, cut] = [apart, v];
  }
  // One brightness seldom parts them when a lamp stands to one side, so several are tried, and also where the light changes at once.
  // The largest sheet found is the one: a smaller one may be only the part of it that is in the sun.
  let found: Corners | null = null;
  const consider = (pieces: number[][], short = 0) => {
    for (const piece of pieces) {
      const c = sheet(piece, soft, w, h, short);
      if (c && (!found || area(c) > area(found))) found = c;
    }
  };
  for (const k of [0.45, 0.6, 0.75, 0.9, 1, 1.12]) consider(pieces(n, w, (i) => soft[i]! > cut * k));
  // Where the light changes gently. What is found like this ends a little short of the paper's edge.
  const gently = (i: number) => {
    const x = i % w;
    const across = soft[x < w - 1 ? i + 1 : i]! - soft[x > 0 ? i - 1 : i]!;
    const down = soft[i + w < n ? i + w : i]! - soft[i >= w ? i - w : i]!;
    return Math.hypot(across, down) < 0.13 * soft[i]!;
  };
  consider(pieces(n, w, (i) => soft[i]! > cut * 0.2 && gently(i)), 3);
  return found && trim(found, grey, w, h);
}

/**
 * The same corners, with each side moved to where the paper really ends: what is found above is up to three dots off, and a strip
 * of the table would stay along the edges. Every side is looked at in many places, each for the sharpest change from dark to light.
 */
function trim(c: Corners, grey: Float32Array, w: number, h: number): Corners {
  const px = c.map((p) => ({ x: p.x * w - 0.5, y: p.y * h - 0.5 }));
  const at = (x: number, y: number) => {
    const [x0, y0] = [Math.floor(between(x, 0, w - 1.001)), Math.floor(between(y, 0, h - 1.001))];
    const [wx, wy] = [between(x - x0, 0, 1), between(y - y0, 0, 1)];
    const i = y0 * w + x0;
    return (grey[i]! * (1 - wx) + grey[i + 1]! * wx) * (1 - wy) + (grey[i + w]! * (1 - wx) + grey[i + w + 1]! * wx) * wy;
  };
  const sides = px.map((a, i) => {
    const b = px[(i + 1) % 4]!;
    const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // Straight into the page.
    const [nx, ny] = [-(b.y - a.y) / long, (b.x - a.x) / long];
    const halves: [number[], number[]] = [[], []];
    let outside = 0;
    for (let k = 1; k < 40; k++) {
      const [x, y] = [a.x + ((b.x - a.x) * k) / 40, a.y + ((b.y - a.y) * k) / 40];
      if (x - nx * 4 < 0 || y - ny * 4 < 0 || x - nx * 4 > w - 1 || y - ny * 4 > h - 1) {
        outside++;
        continue;
      }
      let most = 0.25;
      let best: number | null = null;
      for (let o = -6; o <= 6; o += 0.5) {
        const sum = (way: number) => [1, 2, 3].reduce((t, d) => t + at(x + nx * (o + d * way), y + ny * (o + d * way)), 0);
        const inner = sum(1);
        const change = (inner - sum(-1)) / (inner || 1);
        if (change > most) [most, best] = [change, o];
      }
      if (best !== null) halves[k < 20 ? 0 : 1].push(best);
    }
    // The paper goes on past the edge of the photo there: nothing to cut.
    if (outside > 20) return { a, b };
    const middle = (l: number[]) => l.sort((p, q) => p - q)[l.length >> 1]!;
    const [one, two] = halves.every((l) => l.length > 5) ? [middle(halves[0]), middle(halves[1])] : [1, 1];
    // A little more, so that not even the paper's own edge is left.
    const [start, end] = [one - (two - one) / 2 + 1.5, two + (two - one) / 2 + 1.5];
    return { a: { x: a.x + nx * start, y: a.y + ny * start }, b: { x: b.x + nx * end, y: b.y + ny * end } };
  });
  const trimmed = sides.map((s, i) => {
    // Where this side meets the one before it.
    const r = sides[(i + 3) % 4]!;
    const [ux, uy, vx, vy] = [r.b.x - r.a.x, r.b.y - r.a.y, s.b.x - s.a.x, s.b.y - s.a.y];
    const k = ((s.a.x - r.a.x) * vy - (s.a.y - r.a.y) * vx) / (ux * vy - uy * vx || 1e-9);
    return { x: between((r.a.x + ux * k + 0.5) / w, 0, 1), y: between((r.a.y + uy * k + 0.5) / h, 0, 1) };
  }) as Corners;
  return sound(trimmed) && area(trimmed) > area(c) * 0.85 ? trimmed : c;
}

/** The pieces of dots that are wanted and touch: those large enough to be a page. */
function pieces(n: number, w: number, wanted: (i: number) => boolean): number[][] {
  const seen = new Uint8Array(n);
  const all: number[][] = [];
  for (let start = 0; start < n; start++) {
    if (seen[start] || !wanted(start)) continue;
    const piece = [start];
    seen[start] = 1;
    for (let k = 0; k < piece.length; k++) {
      const i = piece[k]!;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || seen[j] || !wanted(j)) continue;
        seen[j] = 1;
        piece.push(j);
      }
    }
    if (piece.length >= n * 0.15) all.push(piece);
  }
  return all;
}

/** The corners of this piece of the picture, if it is a sheet of paper. `short`: how many dots it ends before the paper does. */
function sheet(paper: number[], soft: Float32Array, w: number, h: number, short: number): Corners | null {
  const far = (of: (x: number, y: number) => number) => {
    let most = -Infinity;
    let at = { x: 0, y: 0 };
    for (const i of paper) {
      const v = of(i % w, Math.floor(i / w));
      if (v > most) [most, at] = [v, { x: i % w, y: Math.floor(i / w) }];
    }
    return at;
  };
  const px: Corners = [far((x, y) => -x - y), far((x, y) => x - y), far((x, y) => x + y), far((x, y) => y - x)];
  px.forEach((p, i) => {
    // Not where the photo itself ends.
    if (p.x > 1 && p.x < w - 2) p.x += i === 0 || i === 3 ? -short : short;
    if (p.y > 1 && p.y < h - 2) p.y += i < 2 ? -short : short;
  });
  const corners = px.map((p) => ({ x: between((p.x + 0.5) / w, 0, 1), y: between((p.y + 0.5) / h, 0, 1) })) as Corners;
  const share = area(corners);
  if (!sound(corners) || share < 0.15 || share > 0.94) return null;
  // Round or ragged: not a sheet. (Writing and fingers leave holes, so not all of it needs to be bright.)
  const fills = paper.length / (area(px) || 1);
  if (fills < 0.7 || fills > 1.18) return null;
  // Every corner is about square, as far as a tilted camera leaves it.
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [px[(i + 3) % 4]!, px[i]!, px[(i + 1) % 4]!];
    const [ux, uy, vx, vy] = [a.x - b.x, a.y - b.y, c.x - b.x, c.y - b.y];
    if (Math.abs((ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1)) > 0.5) return null;
  }
  // Its edges are sharp and what lies beyond is much darker. A shadow across a page has soft edges, or is not that dark.
  const middle = { x: (px[0].x + px[1].x + px[2].x + px[3].x) / 4, y: (px[0].y + px[1].y + px[2].y + px[3].y) / 4 };
  let edges = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [px[i]!, px[(i + 1) % 4]!];
    const steps: number[] = [];
    let outside = 0;
    for (let k = 2; k <= 14; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / 16, y: a.y + ((b.y - a.y) * k) / 16 };
      const d = Math.hypot(middle.x - p.x, middle.y - p.y) || 1;
      const [tx, ty] = [(middle.x - p.x) / d, (middle.y - p.y) / d];
      const [ox, oy] = [Math.round(p.x - tx * 6), Math.round(p.y - ty * 6)];
      if (ox < 0 || oy < 0 || ox >= w || oy >= h) {
        // The paper goes on past the edge of the photo there.
        outside++;
        continue;
      }
      const inner = soft[Math.round(p.y + ty * 5) * w + Math.round(p.x + tx * 5)]!;
      steps.push(soft[oy * w + ox]! / (inner || 1));
    }
    if (outside > 6) continue;
    steps.sort((x, y) => x - y);
    if (steps[Math.floor(steps.length / 2)]! > 0.66) return null;
    edges++;
  }
  return edges >= 2 ? corners : null;
}

/** The average of the dots around each one. */
function blur(from: Float32Array, w: number, h: number, r: number): Float32Array {
  const across = new Float32Array(from.length);
  const out = new Float32Array(from.length);
  const pass = (src: Float32Array, dst: Float32Array, lines: number, length: number, step: number, next: number) => {
    for (let l = 0; l < lines; l++) {
      const o = l * next;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[o + between(k, 0, length - 1) * step]!;
      for (let k = 0; k < length; k++) {
        dst[o + k * step] = sum / (2 * r + 1);
        sum += src[o + Math.min(length - 1, k + r + 1) * step]! - src[o + Math.max(0, k - r) * step]!;
      }
    }
  };
  pass(from, across, h, w, 1, w);
  pass(across, out, w, h, w, 1);
  return out;
}

const PAPER = Math.SQRT2;
/** How large the page comes out, for these corners in a photo of this size: never larger than it is there, nor than `longest`. */
export function pageSize(c: Corners, width: number, height: number, longest: number): { width: number; height: number } {
  const side = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  let w = Math.max(side(c[0], c[1]), side(c[3], c[2]));
  let h = Math.max(side(c[1], c[2]), side(c[0], c[3]));
  // Nearly the shape of a sheet of paper, seen from an angle: it is one.
  const shape = Math.max(w, h) / Math.min(w, h);
  if (!isWhole(c) && shape > 1.33 && shape < 1.5) {
    if (h > w) h = w * PAPER;
    else w = h * PAPER;
  }
  const k = Math.min(1, longest / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** What is inside the corners, made a straight rectangle of this size. */
export function straighten(from: Picture, c: Corners, width: number, height: number): Picture {
  const { data: src, width: sw, height: sh } = from;
  const [p0, p1, p2, p3] = c.map((p) => ({ x: p.x * (sw - 1), y: p.y * (sh - 1) })) as Corners;
  // The view from above: which point of the photo each point of the page is.
  const [dx1, dy1, dx2, dy2] = [p1.x - p2.x, p1.y - p2.y, p3.x - p2.x, p3.y - p2.y];
  const [sx, sy] = [p0.x - p1.x + p2.x - p3.x, p0.y - p1.y + p2.y - p3.y];
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det;
  const k = (dx1 * sy - sx * dy1) / det;
  const [a, b, d, e] = [p1.x - p0.x + g * p1.x, p3.x - p0.x + k * p3.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + k * p3.y];
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, o = 0; y < height; y++) {
    const v = height > 1 ? y / (height - 1) : 0;
    for (let x = 0; x < width; x++, o += 4) {
      const u = width > 1 ? x / (width - 1) : 0;
      const z = g * u + k * v + 1;
      const fx = between((a * u + b * v + p0.x) / z, 0, sw - 1);
      const fy = between((d * u + e * v + p0.y) / z, 0, sh - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const wx = fx - x0;
      const wy = fy - y0;
      const i = (y0 * sw + x0) * 4;
      const right = x0 < sw - 1 ? 4 : 0;
      const down = y0 < sh - 1 ? sw * 4 : 0;
      for (let q = 0; q < 3; q++) {
        const top = src[i + q]! * (1 - wx) + src[i + right + q]! * wx;
        const low = src[i + down + q]! * (1 - wx) + src[i + down + right + q]! * wx;
        out[o + q] = top * (1 - wy) + low * wy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}

/**
 * Takes the shadows and the yellow of a lamp out of a page: the paper becomes white, the ink stays (changed in place). A dark board
 * with chalk on it comes out as black on white, which reads better and prints.
 */
export function tidy(page: Picture, look: Look): Picture {
  if (look === 'photo') return page;
  const { data, width: w, height: h } = page;
  const cell = Math.max(8, Math.round(Math.max(w, h) / 84));
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  const board = isBoard(page, cell * 4);
  if (board) {
    for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255 - light(data, i);
  }
  // The colour of the empty paper in each square: that of its lighter dots.
  let paper: Float32Array[] = [0, 1, 2].map(() => new Float32Array(cols * rows));
  const count = new Uint32Array(256);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      count.fill(0);
      let all = 0;
      const each = (work: (i: number) => void) => {
        for (let y = r * cell; y < Math.min(h, (r + 1) * cell); y += 2) for (let x = c * cell; x < Math.min(w, (c + 1) * cell); x += 2) work((y * w + x) * 4);
      };
      each((i) => { count[light(data, i)]!++; all++; });
      let over = 0;
      let from = 255;
      while (from > 0 && (over += count[from]!) < all * 0.3) from--;
      const sum = [0, 0, 0];
      let used = 0;
      each((i) => {
        if (light(data, i) < from) return;
        for (let q = 0; q < 3; q++) sum[q]! += data[i + q]!;
        used++;
      });
      for (let q = 0; q < 3; q++) paper[q]![r * cols + c] = sum[q]! / Math.max(1, used);
    }
  }
  // A square all covered in ink takes its paper from the squares around it, without moving the edge of a shadow; then the whole is
  // made smooth.
  const around = (p: Float32Array, pick: (a: number, b: number) => number) => {
    const out = new Float32Array(p.length);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let v = p[r * cols + c]!;
        for (let y = Math.max(0, r - 3); y <= Math.min(rows - 1, r + 3); y++) for (let x = Math.max(0, c - 3); x <= Math.min(cols - 1, c + 3); x++) v = pick(v, p[y * cols + x]!);
        out[r * cols + c] = v;
      }
    }
    return out;
  };
  paper = paper.map((p) => {
    const filled = around(around(p, Math.max), Math.min);
    // Something dark and large, such as a picture on the page, is not a shadow: it is not to be made white.
    const sorted = [...filled].sort((a, b) => a - b);
    const least = sorted[Math.floor(sorted.length * 0.9)]! * 0.42;
    for (let i = 0; i < filled.length; i++) filled[i] = Math.max(filled[i]!, least, 1);
    return blur(filled, cols, rows, 1);
  });
  const ink = look === 'ink';
  // Paper from here on is white, and ink from there on is black.
  const [black, white] = board ? [0.5, 0.9] : ink ? [0.5, 0.8] : [0.16, 0.9];
  const curve = new Uint8ClampedArray(1025);
  for (let i = 0; i <= 1024; i++) {
    const v = between((i / 1024 - black) / (white - black), 0, 1);
    curve[i] = 255 * (ink ? v * v * (3 - 2 * v) : v ** 1.15);
  }
  for (let y = 0; y < h; y++) {
    const gy = between((y + 0.5) / cell - 0.5, 0, rows - 1);
    const r0 = Math.floor(gy);
    const r1 = Math.min(rows - 1, r0 + 1);
    const wy = gy - r0;
    for (let x = 0; x < w; x++) {
      const gx = between((x + 0.5) / cell - 0.5, 0, cols - 1);
      const c0 = Math.floor(gx);
      const c1 = Math.min(cols - 1, c0 + 1);
      const wx = gx - c0;
      const i = (y * w + x) * 4;
      const share = (q: number) => {
        const p = paper[q]!;
        const here = (p[r0 * cols + c0]! * (1 - wx) + p[r0 * cols + c1]! * wx) * (1 - wy) + (p[r1 * cols + c0]! * (1 - wx) + p[r1 * cols + c1]! * wx) * wy;
        return Math.min(1, data[i + q]! / here);
      };
      const [red, green, blue] = [share(0), share(1), share(2)];
      if (ink) data[i] = data[i + 1] = data[i + 2] = curve[Math.round((red * 0.3 + green * 0.59 + blue * 0.11) * 1024)]!;
      else {
        data[i] = curve[Math.round(red * 1024)]!;
        data[i + 1] = curve[Math.round(green * 1024)]!;
        data[i + 2] = curve[Math.round(blue * 1024)]!;
      }
    }
  }
  return page;
}

/** Chalk on a dark board: dark, and what stands out from it is lighter. On paper, however dim, what stands out is darker. */
function isBoard({ data, width: w, height: h }: Picture, cell: number): boolean {
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  let up = 0;
  let down = 0;
  const middles: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const dots: number[] = [];
      for (let y = r * cell; y < Math.min(h, (r + 1) * cell); y += 3) for (let x = c * cell; x < Math.min(w, (c + 1) * cell); x += 3) dots.push(light(data, (y * w + x) * 4));
      dots.sort((a, b) => a - b);
      const middle = dots[dots.length >> 1]!;
      middles.push(middle);
      for (const d of dots) {
        if (d > middle) up += (d - middle) ** 2;
        else down += (middle - d) ** 2;
      }
    }
  }
  middles.sort((a, b) => a - b);
  return middles[middles.length >> 1]! < 120 && up > down * 2.2;
}

/** A page to make: this part of the photo, this large, in this look. */
export interface ScanJob { from: Picture; corners: Corners; width: number; height: number; look: Look }
export const scan = ({ from, corners, width, height, look }: ScanJob): Picture => tidy(straighten(from, corners, width, height), look);
