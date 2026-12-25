// The colour behind the screens. A student picks one, or any colour of their own, and every shade the sky and the glass need is
// worked out from it, light and dark, so that the words that stand on it can always be read.

/** The colours offered in Settings. The first, null, is the colour theme's own sky. */
export const BACKDROPS = [
  { id: 'theme', color: null },
  { id: 'ocean', color: '#497888' },
  { id: 'forest', color: '#3d7a59' },
  { id: 'olive', color: '#777c38' },
  { id: 'sunset', color: '#c2703a' },
  { id: 'coral', color: '#c85a5a' },
  { id: 'rose', color: '#b84f80' },
  { id: 'plum', color: '#7f4d92' },
  { id: 'lavender', color: '#6c68bd' },
  { id: 'midnight', color: '#23346b' },
  { id: 'coffee', color: '#7c5b45' },
  { id: 'stone', color: '#5b6674' },
] as const satisfies { id: string; color: string | null }[];
export type BackdropId = (typeof BACKDROPS)[number]['id'];

type Three = [number, number, number];
export const isColor = (x: unknown): x is string => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
const channels = (hex: string): Three => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const curved = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Lightness (0 to 1), strength and hue (in radians), as the eye sees them (OKLCH). */
function seen(hex: string): Three {
  const [r, g, b] = channels(hex).map(linear) as Three;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}
/** The colour of that lightness, strength and hue; weaker when a screen cannot show it that strong. */
function hex(L: number, C: number, h: number): string {
  for (let c = C; ; c -= 0.004) {
    const A = Math.max(0, c) * Math.cos(h);
    const B = Math.max(0, c) * Math.sin(h);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c <= 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, curved(Math.max(0, v)))) * 255).toString(16).padStart(2, '0')).join('');
  }
}
const light = (x: string) => { const [r, g, b] = channels(x).map(linear) as Three; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** How well one can be read on the other: 4.5 is enough for small words. */
export const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
const see = (x: string, alpha: number) => `rgb(${channels(x).map((v) => Math.round(v * 255)).join(' ')} / ${alpha})`;

/** The quieter words that stand straight on a backdrop, in the light and in the dark. Panes have softer ones (globals.css). */
const MUTED = { light: '#1d2438', dark: '#f8fafe' };

/** The custom properties of globals.css for a colour. In the dark it is the colour itself, in the light a lighter one of it. */
export function shadesOf(color: string, dark: boolean): Record<string, string> {
  const [L, C, h] = seen(color);
  // Softer in the light, where a strong pink or orange would shout.
  const c = Math.min(C, dark ? 0.15 : 0.095);
  if (dark) {
    let at = Math.max(0.27, L);
    // A colour too bright for white words goes down until they can be read. The folds of light are only ever darker.
    while (contrast(MUTED.dark, hex(at, c, h)) < 4.6 && at > 0.2) at -= 0.005;
    const pane = (l: number) => hex(l, Math.min(c * 0.62, 0.055), h);
    return {
      '--bg': hex(at, c, h),
      '--sky-top': hex(at - 0.09, c * 0.95, h),
      '--aurora-1': hex(at - 0.02, c * 1.1, h),
      '--aurora-2': hex(at - 0.13, c * 1.15, h + 0.45),
      '--aurora-3': hex(at - 0.07, c * 1.15, h - 0.5),
      '--surface': see(pane(0.265), 0.86),
      '--surface-solid': pane(0.275),
      '--glass-bar': see(pane(0.245), 0.92),
      '--glass-float': see(pane(0.28), 0.98),
      '--bg-subtle': 'rgb(255 255 255 / 0.08)',
      '--border': 'rgb(255 255 255 / 0.2)',
      '--text-muted': MUTED.dark,
    };
  }
  let at = 0.77;
  while (contrast(MUTED.light, hex(at - 0.1, c, h)) < 5 && at < 0.9) at += 0.005;
  return {
    '--bg': hex(at, c * 0.95, h),
    '--sky-top': hex(at - 0.03, c, h),
    '--aurora-1': hex(at - 0.1, c * 1.15, h),
    '--aurora-2': hex(at - 0.06, c * 1.15, h + 0.5),
    '--aurora-3': hex(at + 0.06, c * 0.8, h - 0.5),
    '--surface': 'rgb(255 255 255 / 0.87)',
    '--bg-subtle': see(hex(0.94, Math.min(c * 0.35, 0.03), h), 0.72),
    '--border': see(hex(0.35, c * 0.7, h), 0.2),
    '--text-muted': MUTED.light,
  };
}
/** Every property either of them sets, so that they can be taken away again. */
export const SHADE_NAMES = ['--bg', '--sky-top', '--aurora-1', '--aurora-2', '--aurora-3', '--surface', '--surface-solid', '--glass-bar', '--glass-float', '--bg-subtle', '--border', '--text-muted'];
