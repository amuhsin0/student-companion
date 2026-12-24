// Makes ZANORA's own sounds: the notification sounds and the ringtones for alarms and the focus timer.
//
// They are sounds of nature and of everyday things, on purpose: no music, no melody, no instruments, no drums, no bells and no
// voices, because many students (Muslims above all) do not want those. Please keep it so when you add one. Everything is worked
// out here, with no recordings, so they belong to ZANORA alone.
//
//   node scripts/make-sounds.mjs            (needs ffmpeg, only to pack the finished sounds)
//
// It writes each one twice: for the website (apps/web/public/sounds/*.mp3, which every browser plays) and for the Android app
// (android/native/res/raw/*.ogg, which repeats without a gap). A ringtone is a loop: what still sounds at its end is laid over
// its beginning. The names are listed in apps/web/lib/sounds.ts and android/native/Sounds.java.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 44100;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(root, 'apps', 'web', 'public', 'sounds');
const PHONE = join(root, 'android', 'native', 'res', 'raw');

// ---- Chance and noise ----------------------------------------------------------------------------

/** The same "random" numbers each time, so that the files only change when a sound does. */
let seed = 1;
const chance = () => {
  seed = (seed * 48271) % 2147483647;
  return (seed / 2147483647) * 2 - 1;
};
const between = (a, b) => a + ((chance() + 1) / 2) * (b - a);
const samples = (seconds) => new Float32Array(Math.ceil(seconds * RATE));

/** Keeps what is below (or, high: above) a frequency; the frequency may move. */
function filter(x, cut, { high = false, q = 0.8 } = {}) {
  const out = new Float32Array(x.length);
  let low = 0;
  let band = 0;
  for (let i = 0; i < x.length; i++) {
    const g = 2 * Math.sin((Math.PI * Math.min(RATE / 6.5, typeof cut === 'function' ? cut(i / RATE) : cut)) / RATE);
    low += g * band;
    const top = x[i] - low - band / q;
    band += g * top;
    out[i] = high ? top : low;
  }
  return out;
}
/** Endless rushing (rain, sea): noise through filters, whose end runs on into its beginning. */
function rush(seconds, shape) {
  const once = samples(seconds).map(() => chance());
  const twice = new Float32Array(once.length * 2);
  twice.set(once);
  twice.set(once, once.length);
  return shape(twice, (i) => (i % once.length) / RATE).slice(once.length);
}

// ---- Things that sound -----------------------------------------------------------------------------

/** A drop falling into water: the bubble it makes rings for a moment, higher as it closes. */
function drop(from, to, seconds = 0.2) {
  let phase = 0;
  return samples(seconds).map((_, i) => {
    const t = i / RATE;
    phase += (2 * Math.PI * (to - (to - from) * Math.exp(-t / 0.035))) / RATE;
    const splash = 0.22 * chance() * Math.exp(-t / 0.0025);
    return (Math.sin(phase) + 0.12 * Math.sin(2 * phase)) * Math.exp(-t / (seconds * 0.22)) * Math.min(1, t / 0.003) + splash;
  });
}
/** Knuckles on wood. Its tones die at once and do not fit together, so it is a knock and not a note. big: a door. */
function knock(size = 1, hard = 1) {
  const modes = [[310, 1, 0.034], [497, 0.8, 0.026], [811, 0.65, 0.02], [1267, 0.5, 0.013], [2090, 0.32, 0.008], [3350, 0.16, 0.005]];
  const tap = filter(samples(0.25).map((_, i) => chance() * Math.exp(-i / RATE / 0.0035)), 4200 * hard);
  return tap.map((x, i) => {
    const t = i / RATE;
    let v = 0.55 * x;
    for (const [f, loud, fade] of modes) v += loud * Math.sin((2 * Math.PI * f * t) / size) * Math.exp(-t / (fade * size)) * Math.min(1, t / 0.0006);
    return v;
  });
}
/** One syllable of a bird: a whistle that glides through the given heights, quickly or slowly. */
function chirp(seconds, heights, { shake = 0, speed = 0, rough = 0 } = {}) {
  let phase = 0;
  const n = Math.ceil(seconds * RATE);
  return samples(seconds).map((_, i) => {
    const at = (i / n) * (heights.length - 1);
    const k = Math.min(heights.length - 2, Math.floor(at));
    const soft = (1 - Math.cos(Math.PI * (at - k))) / 2;
    const f = heights[k] + (heights[k + 1] - heights[k]) * soft + shake * Math.sin((2 * Math.PI * speed * i) / RATE);
    phase += (2 * Math.PI * f) / RATE;
    const edge = Math.sin(Math.PI * Math.min(1, (i + 1) / n)) ** 0.6;
    return (Math.sin(phase) + 0.09 * Math.sin(2 * phase) + rough * 0.3 * Math.sin(phase * 1.5)) * edge;
  });
}
/** Birds, each with its own way of calling: [seconds from its beginning, syllable, loudness]. */
const calls = {
  sparrow: () => Array.from({ length: 3 + Math.round(between(0, 2)) }, (_, i) => [i * 0.17 + between(0, 0.03), chirp(between(0.055, 0.08), [between(3300, 3700), between(5000, 5600), between(3000, 3500)]), between(0.7, 1)]),
  finch: () => [...Array.from({ length: 9 }, (_, i) => [i * 0.062, chirp(0.045, [5400 - i * 190, 4100 - i * 130]), 0.45 + i * 0.05]), [0.6, chirp(0.16, [2900, 4700, 3400]), 1]],
  warbler: () => [[0, chirp(0.24, [2700, 3500, 3050, 3900], { shake: 210, speed: 31 }), 0.9], [0.31, chirp(0.12, [4400, 3100]), 0.8], [0.47, chirp(0.2, [3000, 4200, 3700], { shake: 260, speed: 38 }), 0.9]],
  tit: () => [0, 0.27, 0.54].flatMap((at) => [[at, chirp(0.085, [4900, 5150, 4800]), 0.8], [at + 0.115, chirp(0.1, [3650, 3500, 3560]), 0.75]]),
};
const bird = (piece, name, at, loud, side) => calls[name]().forEach(([later, syllable, strong]) => piece.add(at + later, syllable, loud * strong, side));

// ---- Putting them together -------------------------------------------------------------------------

class Piece {
  /** loop: what goes past the end comes in at the beginning. */
  constructor(seconds, loop) {
    this.loop = loop;
    this.left = samples(seconds);
    this.right = samples(seconds);
  }
  /** side: -1 is left, 1 is right. */
  add(at, note, loud = 1, side = 0) {
    const n = this.left.length;
    const from = Math.round(at * RATE);
    const l = loud * Math.cos(((side + 1) * Math.PI) / 4) * Math.SQRT2;
    const r = loud * Math.sin(((side + 1) * Math.PI) / 4) * Math.SQRT2;
    for (let i = 0; i < note.length; i++) {
      const k = from + i;
      if (k >= n && !this.loop) break;
      this.left[k % n] += note[i] * l;
      this.right[k % n] += note[i] * r;
    }
    return this;
  }
  /** The room it sounds in: echoes that grow dense and die away. */
  room(much, long = 0.8) {
    const [l, r] = [this.left, this.right].map((dry, side) => {
      const n = dry.length;
      const wet = new Float32Array(n);
      const shift = side * 23;
      for (const size of [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]) {
        const line = new Float32Array(size + shift);
        const back = 10 ** ((-3 * line.length) / RATE / long);
        let dull = 0;
        // A loop goes round twice: the second time, the echoes of its end are there at its beginning.
        for (let i = this.loop ? -n : 0; i < n; i++) {
          const k = (i + n) % line.length;
          const out = line[k];
          dull = out * 0.72 + dull * 0.28;
          line[k] = (dry[(i + n) % n] + dull * back);
          if (i >= 0) wet[i] += out / 8;
        }
      }
      for (const size of [556, 441, 341]) {
        const line = new Float32Array(size + shift);
        for (let i = this.loop ? -n : 0; i < n; i++) {
          const k = (i + n) % line.length;
          const j = (i + n) % n;
          const out = line[k] - 0.5 * wet[j];
          line[k] = wet[j] + 0.5 * out;
          if (i >= 0) wet[j] = out;
        }
      }
      return dry.map((x, i) => x + much * wet[i]);
    });
    this.left = l;
    this.right = r;
    return this;
  }
  /**
   * Brings its loudest half second to `level` (decibels below full), as an ear hears it: high notes count for more than low
   * ones. The few peaks that would go over the top are rounded off.
   */
  finish(level) {
    const both = [this.left, this.right];
    const heard = both.map((c) => { const top = filter(c, 1500, { high: true }); return c.map((x, i) => 0.75 * x + 0.75 * top[i]); });
    const part = 22048;
    let most = 0;
    for (let from = 0; from + part / 2 < this.left.length; from += part / 4) {
      let sum = 0;
      for (const c of heard) for (let i = from; i < Math.min(c.length, from + part); i++) sum += c[i] ** 2;
      most = Math.max(most, Math.sqrt(sum / (2 * part)));
    }
    const push = 10 ** (level / 20) / most;
    const knee = 0.5;
    const ceiling = 0.78;
    const round = (x) => (Math.abs(x) < knee ? x : Math.sign(x) * (knee + (ceiling - knee) * Math.tanh((Math.abs(x) - knee) / (ceiling - knee))));
    for (const c of both) for (let i = 0; i < c.length; i++) c[i] = round(push * c[i]);
    if (!this.loop) for (const c of [this.left, this.right]) for (let i = 0; i < 2000; i++) c[c.length - 1 - i] *= i / 2000;
    return this;
  }
}

// ---- The sounds -----------------------------------------------------------------------------------

/** ZANORA's own sign: two quick knocks and a drop of water. The ringtone of that name is made of it too. */
function sign(piece, at, loud = 1) {
  return piece.add(at, knock(0.72), 0.75 * loud, -0.25).add(at + 0.125, knock(0.62), 0.85 * loud, 0.25).add(at + 0.27, drop(560, 1500, 0.3), 1.15 * loud, 0);
}

const notices = {
  zanora: () => sign(new Piece(1.3), 0).room(0.42, 0.7).finish(-16),
  drop: () => new Piece(0.9).add(0, drop(430, 1080, 0.24), 1, 0).room(0.6, 0.8).finish(-17),
  bird() {
    const p = new Piece(1);
    [[0, [3400, 5300, 3200], 0.075], [0.14, [3500, 5500, 3300], 0.075], [0.3, [3100, 4700, 3900], 0.13]].forEach(([at, heights, long], i) => p.add(at, chirp(long, heights), 0.8 + i * 0.1, i * 0.2 - 0.2));
    return p.room(0.3, 0.8).finish(-14.5);
  },
  wood: () => new Piece(0.8).add(0, knock(0.8), 0.9, -0.1).add(0.17, knock(0.8, 1.2), 1, 0.1).room(0.3, 0.5).finish(-17),
  bubbles() {
    const p = new Piece(1.1);
    [0, 0.085, 0.15, 0.24, 0.3, 0.41].forEach((at, i) => { const f = between(420, 980); p.add(at, drop(f, f * between(1.7, 2.3), between(0.09, 0.16)), 0.6 + i * 0.06, between(-0.6, 0.6)); });
    return p.room(0.4, 0.6).finish(-17);
  },
};

const ringtones = {
  /** The sign, again and again over running water, a little more urgent in the second half. */
  zanora() {
    const p = new Piece(8, true);
    for (const at of [0, 1.35, 2.7]) sign(p, at, 0.85);
    for (const at of [4, 4.8, 5.6, 6.4]) sign(p, at, 1);
    for (let i = 0; i < 46; i++) { const f = between(500, 1500); p.add(between(0, 8), drop(f, f * between(1.5, 2.1), between(0.05, 0.12)), between(0.05, 0.16), between(-0.9, 0.9)); }
    p.add(0, rush(8, (x) => filter(filter(x, 700, { high: true }), 2600)), 0.05);
    return p.room(0.32, 0.8).finish(-14);
  },
  /** A garden in the morning. */
  birds() {
    const p = new Piece(14, true);
    [['sparrow', 0, 1, -0.3], ['tit', 1.1, 0.8, 0.5], ['warbler', 2.4, 0.95, -0.6], ['sparrow', 3.4, 0.7, 0.7], ['finch', 4.3, 0.95, 0.1], ['tit', 5.5, 0.9, -0.5], ['sparrow', 6.6, 1, 0.3],
      ['warbler', 7.6, 0.9, 0.6], ['finch', 8.7, 0.9, -0.3], ['sparrow', 9.7, 0.8, -0.8], ['tit', 10.4, 1, 0.2], ['warbler', 11.6, 1, -0.2], ['sparrow', 12.7, 1, 0.5]].forEach(([name, at, loud, side]) => bird(p, name, at, loud, side));
    // Others, further away.
    for (let i = 0; i < 9; i++) bird(p, ['sparrow', 'tit', 'warbler', 'finch'][i % 4], between(0, 14), 0.16, between(-1, 1));
    p.add(0, rush(14, (x) => filter(filter(x, 300, { high: true }), 1400)), 0.018);
    return p.room(0.4, 1.3).finish(-12.5);
  },
  /** Rain on leaves and in puddles. */
  rain() {
    const p = new Piece(12, true);
    for (const side of [-0.8, 0.8]) p.add(0, rush(12, (x, t) => filter(filter(x, 900, { high: true }), 7000).map((v, i) => v * (1 + 0.18 * Math.sin((2 * Math.PI * t(i)) / 12 + side) + 0.1 * Math.sin((2 * Math.PI * t(i)) / 4)))), 0.2, side);
    for (let i = 0; i < 520; i++) { const f = between(1500, 5200); p.add(between(0, 12), drop(f, f * 1.25, between(0.015, 0.035)), between(0.05, 0.32), between(-1, 1)); }
    for (let i = 0; i < 40; i++) { const f = between(480, 1000); p.add(between(0, 12), drop(f, f * between(1.7, 2.3), between(0.1, 0.2)), between(0.3, 0.75), between(-0.7, 0.7)); }
    return p.room(0.2, 0.7).finish(-12.5);
  },
  /** Two waves that come in, break and run back. */
  waves() {
    const p = new Piece(14, true);
    // How high the water is at a moment: it rises, breaks quickly, and draws back slowly.
    const swell = (t, from, long) => { const u = (((t - from) % 14) + 14) % 14 / long; return u >= 1 ? 0 : u < 0.36 ? (u / 0.36) ** 2.4 : ((1 - u) / 0.64) ** 1.7; };
    const height = (t) => Math.max(swell(t, 0, 8), 0.85 * swell(t, 6.8, 8.2));
    for (const side of [-0.7, 0.7]) p.add(0, rush(14, (x, t) => {
      const body = filter(filter(x, (s) => 500 + 5200 * height((s + side * 0.25 + 14) % 14)), 170, { high: true });
      return body.map((v, i) => v * (0.09 + height((t(i) + side * 0.25 + 14) % 14)));
    }), 0.8, side);
    return p.room(0.12, 0.9).finish(-10.5);
  },
  /** Someone at the door who does not give up. */
  knock() {
    const p = new Piece(6, true);
    for (const [at, loud] of [[0, 0.75], [0.23, 0.8], [0.46, 0.85], [2, 0.85], [2.2, 0.9], [2.4, 0.95], [3.9, 0.95], [4.08, 1], [4.26, 1], [4.44, 1], [4.62, 1]]) p.add(at, knock(between(0.97, 1.03), 1.2), loud, between(-0.12, 0.12));
    return p.room(0.3, 0.6).finish(-13);
  },
  /** For deep sleepers: the plain beeps of an alarm clock, all on one tone. */
  classic() {
    const p = new Piece(4, true);
    const beep = samples(0.085).map((_, i) => Math.tanh(2.2 * Math.sin((2 * Math.PI * 2050 * i) / RATE)) * Math.min(1, i / 90, (0.085 * RATE - i) / 160));
    for (let bar = 0; bar < 4; bar++) for (let i = 0; i < 4; i++) p.add(bar + i * 0.125, beep, 0.9);
    return p.room(0.05, 0.3).finish(-10.5);
  },
};

// ---- Packing ---------------------------------------------------------------------------------------

function pack(piece, file, options) {
  const n = piece.left.length;
  const wav = Buffer.alloc(n * 8);
  for (let i = 0; i < n; i++) {
    wav.writeFloatLE(piece.left[i], i * 8);
    wav.writeFloatLE(piece.right[i], i * 8 + 4);
  }
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', 'pipe:0', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', ...options, file], { input: wav });
  if (r.error || r.status) throw new Error(`ffmpeg could not write ${file}: ${r.error?.message ?? r.stderr}`);
}
mkdirSync(WEB, { recursive: true });
mkdirSync(PHONE, { recursive: true });
for (const [kind, list] of Object.entries({ notice: notices, ring: ringtones })) {
  for (const [name, make] of Object.entries(list)) {
    seed = 1;
    const piece = make();
    pack(piece, join(WEB, `${kind}-${name}.mp3`), ['-c:a', 'libmp3lame', '-b:a', '112k']);
    pack(piece, join(PHONE, `${kind}_${name}.ogg`), ['-c:a', 'libvorbis', '-q:a', '3']);
    console.log(`${kind} ${name}: ${(piece.left.length / RATE).toFixed(2)} s`);
  }
}
