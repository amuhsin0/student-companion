'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, type CSSProperties } from 'react';
import { NAV } from '@/lib/nav';
import { followDevice, paintBar } from '@/lib/theme';

/**
 * The sky behind every screen: folds of light in the colour theme that keep flowing, drawn on a very small canvas that the
 * browser stretches (the light is soft anyway, so this costs a phone next to nothing).
 *
 * It answers what the student does. Every screen has its own shade of it, and going to another tab carries the sky along
 * sideways; scrolling moves it a little; a touch makes the light swell under the finger; the horizon is warm in the morning and
 * towards the evening; and light and dark fade into each other. Left alone for a while it comes to rest, so a screen that stays
 * on during a study session does not cost battery. For people who ask for less motion it stands still.
 *
 * Without WebGL the plain gradients of .sky in globals.css show instead.
 */

const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAGMENT = `precision highp float;
uniform vec2 uSize; uniform float uTime; uniform vec2 uShift; uniform vec3 uTouch; uniform vec3 uKind;
uniform vec3 uBase; uniform vec3 uTop; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform vec3 uWarm; uniform vec3 uLight;
float noise(vec2 v){return fract(sin(dot(v,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 uv=gl_FragCoord.xy/uSize;
  float wide=uSize.x/uSize.y;
  vec2 q=vec2((uv.x-.5)*wide,uv.y-.5)*(wide>1.?1.7:2.3)+uShift;
  vec2 d=vec2((uv.x-uTouch.x)*wide,uv.y-uTouch.y);
  float touch=uTouch.z*exp(-dot(d,d)*16.);
  q+=d*touch*1.8;
  float t=uTime;
  vec2 w=q;
  w+=.44*vec2(sin(w.y*1.8+t*.9),cos(w.x*1.6-t*.7));
  w+=.30*vec2(sin(w.y*2.7-t*.6+1.7),cos(w.x*2.9+t*.8+.6));
  w+=.16*vec2(sin(w.y*4.3+t*.5+4.),cos(w.x*4.1-t*.6+2.));
  float f=.5+.5*sin(w.x*1.5+w.y*.9);
  float g=.5+.5*sin(w.y*1.6-w.x*1.1+2.1);
  float h=.5+.5*sin((w.x+w.y)*1.2+4.2);
  float fold=pow(1.-abs(sin(w.x*1.2+w.y*1.6)),4.);
  vec3 c=mix(uA,uB,smoothstep(.15,.85,f));
  c=mix(c,uC,smoothstep(.4,1.,g)*.85);
  vec3 col=mix(uBase,c,uKind.x*(.25+.75*smoothstep(.05,.95,h)));
  col=mix(col,uWarm,uKind.z*smoothstep(.62,0.,uv.y)*(.35+.65*g));
  col=mix(col,uLight,clamp(fold*uKind.y+touch*.5*uKind.x,0.,1.));
  col=mix(vec3(dot(col,vec3(.299,.587,.114))),col,1.22);
  col=mix(col,uTop,smoothstep(.9,1.,uv.y));
  col+=(noise(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor=vec4(col,1.);
}`;

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.trim().slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Each screen's own shade: the colour of its icon. The dashboard and the public pages keep the colour theme's own. */
const SHADES: Record<string, string> = {
  planner: '#0ea5e9', courses: '#10b981', library: '#8b5cf6', progress: '#ff8a80', notifications: '#ec4899', tutor: '#a855f7',
};
/** The horizon at an hour of the day: its colour, and how strongly it shows (0 to 1). */
function horizon(hour: number): { warm: string; much: number } {
  if (hour >= 5 && hour < 9) return { warm: '#ffb199', much: 1 };
  if (hour >= 9 && hour < 15) return { warm: '#ffdcc4', much: 0.35 };
  if (hour >= 15 && hour < 19) return { warm: '#ff9da6', much: 0.75 };
  return { warm: '#8f7bff', much: 0.45 };
}

const COLORS = ['uBase', 'uTop', 'uA', 'uB', 'uC', 'uWarm', 'uLight'] as const;
type Look = Record<(typeof COLORS)[number], Rgb> & { uKind: Rgb };

/** The sky's colours now: from the colour theme and light or dark (custom properties in globals.css), the screen and the hour. */
function lookFor(slug: string): Look {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const read = (name: string) => rgb(css.getPropertyValue(name));
  const dark = root.dataset.theme === 'dark';
  const { warm, much } = horizon(new Date().getHours());
  const shade = root.dataset.accent === 'onyx' ? undefined : SHADES[slug];
  // Darker in the dark, so that words that stand straight on the sky can be read wherever its light is.
  const own = shade && (dark ? mix(rgb(shade), [0, 0, 0.1], 0.45) : mix(rgb(shade), [1, 1, 1], 0.14));
  const c = read('--aurora-3');
  const a = read('--aurora-1');
  return {
    uBase: read('--bg'),
    uTop: read('--sky-top'),
    uA: a,
    uB: own ? mix(read('--aurora-2'), own, 0.3) : read('--aurora-2'),
    uC: own ? mix(c, own, 0.85) : c,
    uWarm: rgb(warm),
    uLight: dark ? mix(a, [0.75, 0.85, 1], 0.45) : [1, 1, 1],
    // How much colour, how bright the crest of a fold is, and how warm the horizon.
    uKind: dark ? [0.48, 0.13, much * 0.12] : [0.42, 0.55, much * 0.38],
  };
}

const FRAME = 1000 / 30;
/** After this long without a touch, a key or scrolling, the sky slows down and stops. */
const REST_AFTER = 25_000;

function start(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const at: Record<string, WebGLUniformLocation | null> = {};

  const build = () => {
    const program = gl.createProgram();
    for (const [kind, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(kind);
      if (!shader) return false;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    for (const name of [...COLORS, 'uSize', 'uTime', 'uShift', 'uTouch', 'uKind']) at[name] = gl.getUniformLocation(program, name);
    return true;
  };
  if (!build()) return null;

  let slug = '';
  let want = lookFor(slug);
  const now = structuredClone(want);
  let place = 0;
  const shift = [0, 0];
  const touch = { x: 0.5, y: 0.5, now: 0, want: 0 };
  let time = Math.random() * 40;
  let speed = 1;
  let lastMove = performance.now();
  let last = 0;
  let frame = 0;
  let lost = false;

  const size = () => {
    const box = canvas.getBoundingClientRect();
    const scale = Math.min(0.28, 260 / Math.max(box.width, box.height, 1));
    canvas.width = Math.max(2, Math.round(box.width * scale));
    canvas.height = Math.max(2, Math.round(box.height * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const draw = () => {
    for (const name of COLORS) gl.uniform3fv(at[name]!, now[name]);
    gl.uniform3fv(at.uKind!, now.uKind);
    gl.uniform2f(at.uSize!, canvas.width, canvas.height);
    gl.uniform1f(at.uTime!, time);
    gl.uniform2f(at.uShift!, shift[0]!, shift[1]!);
    gl.uniform3f(at.uTouch!, touch.x, touch.y, touch.now);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.dataset.on = '';
  };

  /** Goes a share of the way to where it should be; true while it is still on its way. */
  const glide = (share: number) => {
    let moving = false;
    const step = (from: number, to: number) => {
      if (Math.abs(to - from) < 0.002) return to;
      moving = true;
      return from + (to - from) * share;
    };
    for (const name of [...COLORS, 'uKind'] as const) for (let i = 0; i < 3; i++) now[name][i] = step(now[name][i]!, want[name][i]!);
    shift[0] = step(shift[0]!, place * 0.5);
    shift[1] = step(shift[1]!, -window.scrollY * 0.0006);
    touch.now = step(touch.now, touch.want);
    return moving;
  };

  const tick = (t: number) => {
    frame = 0;
    if (lost || document.hidden) return;
    if (t - last < FRAME - 4) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    const resting = t - lastMove > REST_AFTER;
    speed += ((resting ? 0 : 1) - speed) * Math.min(1, dt * 0.8);
    time += dt * 0.3 * speed;
    const moving = glide(1 - Math.exp(-dt * 2.6));
    draw();
    if (moving || speed > 0.02) frame = requestAnimationFrame(tick);
  };
  const go = () => {
    if (lost) return;
    if (still.matches) {
      glide(1);
      draw();
      return;
    }
    lastMove = performance.now();
    if (!frame) {
      last = lastMove;
      frame = requestAnimationFrame(tick);
    }
  };

  const onDown = (e: PointerEvent) => {
    touch.x = e.clientX / window.innerWidth;
    touch.y = 1 - e.clientY / window.innerHeight;
    touch.want = 1;
    go();
  };
  const onUp = () => {
    touch.want = 0;
    go();
  };
  const onSize = () => {
    size();
    go();
    if (!frame) draw();
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    delete canvas.dataset.on;
  };
  const onBack = () => {
    lost = !build();
    onSize();
  };
  const restyle = () => {
    want = lookFor(slug);
    go();
  };
  const seen = () => !document.hidden && restyle();
  const theme = new MutationObserver(restyle);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] });
  const off = new AbortController();
  const listen = { signal: off.signal, passive: true } as const;
  window.addEventListener('pointerdown', onDown, listen);
  window.addEventListener('pointerup', onUp, listen);
  window.addEventListener('pointercancel', onUp, listen);
  window.addEventListener('pointermove', go, listen);
  window.addEventListener('keydown', go, listen);
  window.addEventListener('scroll', go, listen);
  window.addEventListener('resize', onSize, listen);
  document.addEventListener('visibilitychange', seen, listen);
  still.addEventListener('change', go, listen);
  canvas.addEventListener('webglcontextlost', onLost, { signal: off.signal });
  canvas.addEventListener('webglcontextrestored', onBack, listen);
  size();
  go();

  return {
    /** Another screen: its shade, and its place in the menu (the sky slides that way). */
    show(next: string, index: number) {
      slug = next;
      place = index;
      restyle();
    },
    stop() {
      off.abort();
      theme.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}

/** Stars (dark) or motes of light (light): left %, top %, size in px. Three groups, which glimmer one after another. */
const DOTS: [number, number, number][][] = [
  [[6, 8, 2], [23, 31, 1.5], [41, 12, 2.5], [58, 44, 1.5], [74, 9, 2], [91, 27, 1.5], [14, 62, 2], [37, 78, 1.5], [66, 70, 2], [86, 88, 2.5], [49, 93, 1.5]],
  [[11, 21, 1.5], [31, 5, 2], [52, 24, 1.5], [69, 33, 2.5], [83, 15, 1.5], [96, 48, 2], [4, 45, 2.5], [27, 54, 1.5], [55, 61, 2], [78, 58, 1.5], [18, 86, 2]],
  [[17, 11, 2.5], [36, 40, 2], [47, 4, 1.5], [63, 18, 2], [88, 6, 2.5], [79, 39, 1.5], [9, 74, 1.5], [44, 66, 2.5], [71, 83, 1.5], [94, 71, 2], [60, 96, 2]],
];
const v = (vars: Record<string, string>) => vars as CSSProperties;

export function Sky() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sky = useRef<ReturnType<typeof start>>(null);
  const slug = usePathname().split('/')[1] ?? '';

  useEffect(() => {
    sky.current = canvas.current && start(canvas.current);
    return () => sky.current?.stop();
  }, []);
  // The sky is on every page, so here every page follows the phone into the dark.
  useEffect(followDevice, []);
  useEffect(() => {
    paintBar();
    const index = NAV.findIndex((i) => i.slug === slug);
    sky.current?.show(slug, Math.max(index, 0) * (document.documentElement.dir === 'rtl' ? -1 : 1));
  }, [slug]);

  // With a mouse, the edge of the glass under the pointer catches its light (see .card::before in globals.css).
  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const follow = (e: PointerEvent) => {
      const pane = (e.target as Element | null)?.closest?.<HTMLElement>('.card, .glass-panel');
      if (!pane) return;
      const box = pane.getBoundingClientRect();
      pane.style.setProperty('--mx', `${e.clientX - box.left}px`);
      pane.style.setProperty('--my', `${e.clientY - box.top}px`);
    };
    window.addEventListener('pointermove', follow, { passive: true });
    return () => window.removeEventListener('pointermove', follow);
  }, []);

  return (
    <div aria-hidden className="sky">
      <canvas ref={canvas} />
      <div className="sky-dots">
        {DOTS.map((group, i) => (
          <div key={i} className="sky-group" style={v({ '--d': `${i * -2.6}s` })}>
            {group.map(([left, top, px]) => <i key={`${left}-${top}`} style={{ left: `${left}%`, top: `${top}%`, width: px, height: px }} />)}
          </div>
        ))}
      </div>
      <i className="sky-comet" />
    </div>
  );
}
