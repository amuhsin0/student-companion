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

/** Noise that swells and fades, brighter or darker on its way: a breath of air. from and to are the height at its ends. */
function whisk(seconds, from, to, { low = 0.45, peak = 0.6 } = {}) {
  const x = samples(seconds + 0.02).map(() => chance());
  const at = (t) => from + (to - from) * Math.min(1, t / seconds);
  const y = filter(filter(x, (t) => at(t) * low, { high: true, q: 1 }), at, { q: 1.1 });
  return y.map((v, i) => { const u = Math.min(1, i / RATE / seconds); return v * (u < peak ? Math.sin((Math.PI / 2) * (u / peak)) ** 1.6 : Math.cos((Math.PI / 2) * ((u - peak) / (1 - peak))) ** 1.4); });
}
/** The same, going from one side to the other. */
function across(piece, at, sound, loud, from, to) {
  const n = sound.length;
  piece.add(at, sound.map((v, i) => v * Math.cos((Math.PI / 2) * (i / n))), loud, from).add(at, sound.map((v, i) => v * Math.sin((Math.PI / 2) * (i / n))), loud, to);
}
/** One of the thousands of tiny bubbles that make running water: big ones are low and last, small ones are high and gone at once. */
function bubble(size) {
  const f = 3 / size;
  const fade = 0.13 / size + 0.0072 * size ** -1.5;
  const rise = fade * (0.03 + 0.12 * ((chance() + 1) / 2));
  let phase = 0;
  return samples(Math.min(0.25, 6 / fade)).map((_, i) => {
    const t = i / RATE;
    phase += (2 * Math.PI * Math.min(15000, f * (1 + rise * t))) / RATE;
    return Math.sin(phase) * Math.exp(-fade * t) * Math.min(1, t / 0.0004);
  });
}
/** Something small and hard that is hit: [height, loudness, seconds]. */
const click = (parts, grit = 0.3) => samples(0.07).map((_, i) => {
  const t = i / RATE;
  let v = grit * chance() * Math.exp(-t / 0.0012);
  for (const [f, loud, fade] of parts) v += loud * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / fade);
  return v * Math.min(1, t / 0.00025);
});
const stone = (size) => click([[2350 / size, 1, 0.008], [3480 / size, 0.7, 0.006], [5210 / size, 0.45, 0.004], [7100 / size, 0.2, 0.003]]);
const key = (size) => click([[390 / size, 0.9, 0.011], [1720 / size, 0.6, 0.005], [2930 / size, 0.4, 0.004]], 0.6);
const tick = (size) => click([[920 / size, 0.55, 0.009], [2620 / size, 1, 0.005], [4130 / size, 0.6, 0.004]], 0.5);
/** How rough paper is under a pencil or a hand: a loudness that jumps about, `grain` times a second. */
function paper(seconds, grain, rough) {
  let now = 1;
  let next = 1;
  const step = RATE / grain;
  return samples(seconds).map((_, i) => {
    if (i % Math.round(step) === 0) { now = next; next = 1 - rough + rough * (chance() + 1); }
    return now + (next - now) * ((i % Math.round(step)) / step);
  });
}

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
    const ceiling = 0.62;
    const round = (x) => (Math.abs(x) < knee ? x : Math.sign(x) * (knee + (ceiling - knee) * Math.tanh((Math.abs(x) - knee) / (ceiling - knee))));
    for (const c of both) for (let i = 0; i < c.length; i++) c[i] = round(push * c[i]);
    if (!this.loop) for (const c of [this.left, this.right]) for (let i = 0; i < 2000; i++) c[c.length - 1 - i] *= i / 2000;
    return this;
  }
}

// ---- The sounds -----------------------------------------------------------------------------------

/**
 * ZANORA's own sign, in three parts like its name: "Za", a breath of air that brightens; "no", a deep round drop with the touch
 * of a finger in it; "ra", a clear drop that throws a little spray. Each one glides, so there is no note and no tune in it.
 */
function sign(piece, at, loud = 1, spray = true) {
  across(piece, at, whisk(0.2, 1500, 6400, { peak: 0.72 }), 0.62 * loud, -0.75, 0.55);
  let phase = 0;
  const body = samples(0.16).map((_, i) => { const t = i / RATE; phase += (2 * Math.PI * (92 + 120 * Math.exp(-t / 0.018))) / RATE; return Math.sin(phase) * Math.exp(-t / 0.032) * Math.min(1, t / 0.002); });
  piece.add(at + 0.165, body, 0.85 * loud).add(at + 0.165, knock(0.5), 0.34 * loud, -0.1).add(at + 0.17, drop(340, 740, 0.3), 0.95 * loud, -0.22);
  piece.add(at + 0.335, stone(0.8), 0.13 * loud, 0.2).add(at + 0.337, drop(820, 2050, 0.36), 0.95 * loud, 0.2);
  if (spray) [[0.43, 0.00115, -0.6], [0.475, 0.00085, 0.75], [0.53, 0.001, -0.25], [0.6, 0.0007, 0.5], [0.69, 0.0008, -0.8]].forEach(([later, size, side], i) => piece.add(at + later, bubble(size), (0.42 - i * 0.065) * loud, side));
  return piece;
}

const notices = {
  zanora: () => sign(new Piece(1.7), 0).room(0.55, 1.05).finish(-15),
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
  /** A page of a book that is turned. */
  page() {
    const p = new Piece(0.85);
    const turn = whisk(0.36, 1300, 5200, { low: 0.4, peak: 0.55 });
    const rough = paper(0.4, 210, 0.75);
    across(p, 0, turn.map((v, i) => v * rough[i]), 1, 0.6, -0.6);
    return p.add(0.3, filter(samples(0.12).map((_, i) => chance() * Math.exp(-i / RATE / 0.018)), 1100), 1.1, -0.5).add(0.31, stone(1.6), 0.05, -0.5).room(0.16, 0.4).finish(-17);
  },
  /** A pencil that ticks something off: a short stroke down and a long one up. */
  pencil() {
    const p = new Piece(0.75);
    const stroke = (seconds, from, to) => { const x = whisk(seconds, from, to, { low: 0.42, peak: 0.45 }); const rough = paper(seconds + 0.1, 520, 0.85); return x.map((v, i) => v * rough[i]); };
    return p.add(0, tick(1.5), 0.2, -0.3).add(0.004, stroke(0.1, 4300, 3300), 1, -0.3).add(0.135, stroke(0.24, 3400, 6600), 1.05, 0.15).room(0.14, 0.35).finish(-17);
  },
  /** Three keys of a keyboard, the last one big. */
  keys() {
    const p = new Piece(0.75);
    [[0, 1, 0.75, -0.3], [0.105, 1.07, 0.7, 0.1], [0.25, 1.35, 1, 0.35]].forEach(([at, size, loud, side]) => p.add(at, key(size), loud, side).add(at + 0.062, key(size * 0.86), loud * 0.32, side));
    return p.room(0.2, 0.35).finish(-17);
  },
  stones: () => new Piece(0.7).add(0, stone(1.05), 0.85, -0.25).add(0.125, stone(0.92), 1, 0.2).add(0.187, stone(1), 0.45, 0.25).room(0.34, 0.5).finish(-17.5),
  /** A breath of wind that takes some leaves along. */
  breeze() {
    const p = new Piece(1.3);
    across(p, 0, whisk(0.95, 700, 3000, { low: 0.4, peak: 0.42 }), 1, -0.8, 0.8);
    for (let i = 0; i < 22; i++) p.add(0.15 + between(0, 0.65), click([[between(3800, 6500), 0.5, 0.002]], 0.8), between(0.04, 0.16), between(-0.8, 0.8));
    return p.room(0.3, 0.8).finish(-16.5);
  },
};


/** Running water, as bubbles: how many a second, and how loud. */
function water(piece, seconds, many, loud) {
  for (let i = 0; i < seconds * many; i++) {
    const size = 0.0006 * 9 ** (((chance() + 1) / 2) ** 1.5);
    piece.add(between(0, seconds), bubble(size), loud * (size / 0.0054) ** 0.8 * ((chance() + 1) / 2) ** 2.2, between(-0.9, 0.9));
  }
}
/** Rain that falls close by: the rushing of it all, small drops on leaves and big ones in puddles. */
function shower(p, seconds, loud = 1) {
  for (const side of [-0.8, 0.8]) p.add(0, rush(seconds, (x, t) => filter(filter(x, 900, { high: true }), 7000).map((v, i) => v * (1 + 0.18 * Math.sin((2 * Math.PI * t(i)) / seconds + side) + 0.1 * Math.sin((2 * Math.PI * t(i) * 3) / seconds)))), 0.2 * loud, side);
  for (let i = 0; i < seconds * 43; i++) { const f = between(1500, 5200); p.add(between(0, seconds), drop(f, f * 1.25, between(0.015, 0.035)), between(0.05, 0.32) * loud, between(-1, 1)); }
  for (let i = 0; i < seconds * 3.3; i++) { const f = between(480, 1000); p.add(between(0, seconds), drop(f, f * between(1.7, 2.3), between(0.1, 0.2)), between(0.3, 0.75) * loud, between(-0.7, 0.7)); }
}

const ringtones = {
  /** The sign over a quiet stream: calls slowly at first, waits for an answer, and gets more urgent until someone comes. */
  zanora() {
    const p = new Piece(12, true);
    const answer = (at, loud) => p.add(at, knock(0.6), 0.5 * loud, 0.35).add(at + 0.13, knock(0.55), 0.6 * loud, 0.45);
    for (const [at, loud] of [[0, 0.72], [1.9, 0.78], [3.8, 0.84], [5.3, 0.88]]) { sign(p, at, loud); answer(at + 0.8, loud); }
    for (const [at, loud] of [[6.8, 0.92], [7.9, 0.94]]) { sign(p, at, loud); answer(at + 0.62, loud); }
    for (const at of [9, 9.62, 10.24, 10.86]) sign(p, at, 1, false);
    water(p, 12, 45, 0.15);
    return p.room(0.36, 0.95).finish(-14.5);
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
    shower(p, 12);
    return p.room(0.2, 0.7).finish(-12.5);
  },
  /** Rain with thunder, near and then further away. */
  storm() {
    const p = new Piece(16, true);
    shower(p, 16, 0.62);
    const thunder = (seconds, near) => {
      const blows = Array.from({ length: 11 }, (_, i) => [i * seconds * 0.055 + between(0, 0.12), between(0.35, 1) * 0.86 ** i, between(0.12, 0.5)]);
      const x = filter(filter(samples(seconds).map(() => chance()), (t) => 150 + near * 1500 * Math.exp(-t / 0.35), { q: 1.2 }), 60, { high: true });
      return x.map((v, i) => { const t = i / RATE; return v * blows.reduce((sum, [at, loud, fade]) => sum + (t > at ? loud * Math.min(1, (t - at) / 0.02) * Math.exp(-(t - at) / fade) : 0), 0) * Math.min(1, (seconds - t) / 0.6); });
    };
    p.add(1, thunder(5, 1), 2.6, -0.2).add(8.8, thunder(5.5, 0.45), 2.8, 0.45);
    return p.room(0.35, 1.8).finish(-11.5);
  },
  /** A small river over stones. */
  stream() {
    const p = new Piece(12, true);
    water(p, 12, 165, 1);
    p.add(0, rush(12, (x) => filter(filter(x, 500, { high: true }), 3200)), 0.035, -0.5).add(0, rush(12, (x) => filter(filter(x, 700, { high: true }), 4200)), 0.03, 0.5);
    return p.room(0.22, 0.7).finish(-13);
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
  /** A summer night: crickets, each with its own speed. */
  night() {
    const p = new Piece(12, true);
    const cricket = (f, pulses) => samples(pulses * 0.029).map((_, i) => { const t = (i / RATE) % 0.029; return t < 0.018 ? Math.sin((Math.PI * t) / 0.018) ** 1.5 * (Math.sin((2 * Math.PI * f * i) / RATE) + 0.12 * Math.sin((4 * Math.PI * f * i) / RATE)) : 0; });
    for (const [every, f, pulses, loud, side, late] of [[0.6, 4350, 4, 1, -0.5, 0], [0.75, 4720, 3, 0.65, 0.6, 0.21], [1, 4080, 6, 0.4, 0.1, 0.4], [0.5, 4980, 3, 0.16, -0.9, 0.12]]) {
      for (let at = 0; at < 11.99; at += every) p.add(at + late + between(0, 0.03), cricket(f + between(-25, 25), pulses), loud * between(0.8, 1), side);
    }
    p.add(0, rush(12, (x) => filter(filter(x, 250, { high: true }), 900)), 0.03);
    return p.room(0.4, 1.2).finish(-14);
  },
  /** Wood that burns in a camp fire. */
  fire() {
    const p = new Piece(12, true);
    for (let i = 0; i < 250; i++) { const f = between(1300, 5200); p.add(between(0, 12), click([[f, 0.8, between(0.0012, 0.004)], [f * 1.63, 0.4, 0.0015]], 0.9), 0.05 + 0.75 * ((chance() + 1) / 2) ** 4, between(-0.7, 0.7)); }
    for (let i = 0; i < 16; i++) { const at = between(0, 12); const side = between(-0.5, 0.5); p.add(at, knock(between(0.35, 0.6), 1.4), between(0.3, 0.75), side); for (let k = 0; k < 5; k++) p.add(at + between(0.01, 0.12), click([[between(2500, 5500), 0.8, 0.002]], 0.9), between(0.1, 0.4), side); }
    const flames = paper(12, 5, 0.5);
    p.add(0, rush(12, (x) => filter(filter(x, 110, { high: true }), 620)).map((v, i) => v * flames[i] * Math.min(1, Math.min(i, flames.length - i) / 9000 + 0.4)), 0.32).add(0, rush(12, (x) => filter(x, 3200, { high: true })), 0.018);
    return p.room(0.14, 0.5).finish(-15);
  },
  /** A clock on the wall, each tick a little louder. */
  clock() {
    const p = new Piece(8, true);
    for (let i = 0; i < 16; i++) p.add(i * 0.5, tick(i % 2 ? 1.22 : 1), 0.6 + (i / 15) * 0.4, i % 2 ? 0.15 : -0.15).add(i * 0.5 + 0.021, tick(1.6), 0.16, 0);
    return p.room(0.4, 0.5).finish(-15);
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
    pack(piece, join(WEB, `${kind}-${name}.mp3`), ['-c:a', 'libmp3lame', '-b:a', '144k']);
    pack(piece, join(PHONE, `${kind}_${name}.ogg`), ['-c:a', 'libvorbis', '-q:a', '3']);
    console.log(`${kind} ${name}: ${(piece.left.length / RATE).toFixed(2)} s`);
  }
}
