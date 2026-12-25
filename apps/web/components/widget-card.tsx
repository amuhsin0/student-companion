'use client';

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { AlarmClock, BarChart3, CalendarCheck, Check, FileText, GraduationCap, Layers, LayoutGrid, NotebookPen, Play, Plus, Search, Smartphone, Timer } from '@/components/icons';
import { addWidget, askAppAgain, chooseSkin, quietTimers, showOnWidget, useAlarms, widgetSkins } from '@/lib/alarm';
import { BUTTONS, SKINS, WIDGETS, makeGlance, type Glance, type GlanceWords, type Skin, type Skins, type Widget } from '@/lib/glance';
import { currentUniversity } from '@/lib/me';
import { PLAN_CHANGED, addDays, plannerApi } from '@/lib/planner';
import { useI18n, type I18n } from './i18n-provider';
import { PanelHead, ProgressRing } from './ui';

/** The lengths that the timer can be started with on the Home screen. */
const LENGTHS = [25, 50, 90];

function words({ t, lang, dir, fill, plural, day, dur }: I18n): GlanceWords {
  const g = t.glance;
  return {
    rtl: dir === 'rtl',
    open: g.open,
    labels: { class: t.dashboard.class, study: t.planner.kinds.study!, exam: g.exam },
    none: { class: g.noClass, study: g.noStudy, exam: g.noExam },
    type: (a) => t.planner.types[a] ?? g.exam,
    today: t.calendar.today,
    tomorrow: t.calendar.tomorrow,
    inDays: (n) => plural(t.calendar.inDays, n),
    now: (time) => fill(g.now, { time }),
    weekday: (d) => day(d, { weekday: 'long' }),
    date: (d) => day(d, { day: 'numeric', month: 'short' }),
    heading: (d) => day(d, { weekday: 'long', day: 'numeric', month: 'long' }),
    more: {
      days: (n) => plural(t.progress.days, n),
      // Under a narrow bar: three letters, or the one that Arabic has for each, or the first two.
      dayName: (d) => (lang === 'en' ? day(d, { weekday: 'short' }) : lang === 'ar' ? day(d, { weekday: 'narrow' }) : day(d, { weekday: 'long' }).slice(0, 2)),
      week: g.week,
      length: (m) => fill(g.ofStudy, { time: dur(m) }),
      noStudy: g.noStudy,
      focus: {
        title: t.focus.title, what: t.focus.studying, until: g.now, stop: t.alarm.stop, up: t.focus.timeUp, body: t.focus.timeUpNotice, quiet: quietTimers(),
        lengths: LENGTHS.map((n) => ({ minutes: n, name: fill(t.common.min, { n }) })),
      },
      buttons: BUTTONS.map((b) => ({ search: t.search.title, courses: t.nav.items.courses.short, review: t.library.tabs.cards, notes: t.library.tabs.notes, alarm: t.alarm.title, planner: t.nav.items.planner.short })[b]),
      skins: widgetSkins(),
    },
  };
}

/** Works out what the widgets are to show, and leaves it for the phone. */
async function refreshGlance(i18n: I18n): Promise<Glance | null> {
  const uni = await currentUniversity();
  if (!uni) return null;
  const planner = plannerApi(uni);
  // From yesterday, whatever the time zone. Three weeks, so that the last days have a next session too.
  const from = addDays(new Date().toISOString().slice(0, 10), -1);
  const [plan, courses, assessments, fixed] = await Promise.all([planner.plan(from, addDays(from, 21)), planner.courses(), planner.assessments(), planner.fixedEvents()]);
  const made = makeGlance({ plan, courses, assessments, fixed }, words(i18n));
  showOnWidget(made);
  return made;
}

const AGAIN = 20 * 60_000;

/** Keeps the widgets on the Home screen up to date while the app is open. Without a widget it does nothing. */
export function WidgetWatch() {
  const i18n = useI18n();
  const { phone } = useAlarms();
  const placed = !!phone?.glance?.placed;
  useEffect(() => {
    if (!placed) return;
    let last = 0;
    let wait: ReturnType<typeof setTimeout> | undefined;
    // Changes come in groups, and the first screen loads before this does.
    const soon = () => {
      clearTimeout(wait);
      wait = setTimeout(() => {
        last = Date.now();
        refreshGlance(i18n).catch(() => {});
      }, 3000);
    };
    const back = () => void (document.visibilityState === 'visible' && Date.now() - last > AGAIN && soon());
    soon();
    window.addEventListener(PLAN_CHANGED, soon);
    document.addEventListener('visibilitychange', back);
    return () => {
      clearTimeout(wait);
      window.removeEventListener(PLAN_CHANGED, soon);
      document.removeEventListener('visibilitychange', back);
    };
  }, [placed, i18n]);
  return null;
}

/**
 * In Settings: the five widgets as they will look. In the Android app also their colours, and a button that puts one on the Home
 * screen; a browser says that they come with the app.
 */
export function WidgetCard() {
  const i18n = useI18n();
  const { t, fill } = i18n;
  const g = t.glance;
  const { phone } = useAlarms();
  const widget = phone?.glance;
  const [made, setMade] = useState<Glance | null>(null);
  const [skins, setSkins] = useState<Skins>(widgetSkins);
  // Ready before the tap: the app can only be opened in it.
  const refresh = useCallback(() => refreshGlance(i18n).then(setMade).catch(() => {}), [i18n]);
  useEffect(() => {
    if (widget || !phone) void refresh();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, not after each hand-over
  }, [!!widget, !phone, refresh]);
  const five = !!widget?.kinds;
  return (
    <section className="card h-fit min-w-0 overflow-hidden" aria-label={g.title}>
      <PanelHead thing="set-widget" icon={LayoutGrid} tone="violet" title={g.title} hint={phone ? g.about : g.appOnly} className="px-5 pt-5" />
      <div className="px-5 pb-5 pt-4">
        {phone && !five && (
          <p className="mb-4 rounded-2xl bg-amber-soft px-4 py-3 text-sm font-semibold text-ink">
            {widget ? g.fiveNeed : g.newerApp} <button type="button" onClick={askAppAgain} className="font-bold text-blue underline underline-offset-2">{t.sounds.haveIt}</button>
          </p>
        )}
        {(widget || !phone) && (
          <ul className="grid gap-5 lg:grid-cols-2">
            {WIDGETS.filter((w) => five || !phone || w === 'day').map((w) => {
              const on = !!widget && (five ? widget.kinds![w] ?? 0 : widget.placed) > 0;
              const kind = g.kinds[w];
              return (
                <li key={w} className="min-w-0">
                  <Look widget={w} made={made} skin={w === 'day' ? null : skins[w]} />
                  <div className="mt-2.5 flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-bold leading-tight text-ink">{kind.name}</h3>
                      <p className="mt-0.5 text-sm text-muted">{kind.line}</p>
                      {on && <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-emerald"><Check size={16} aria-hidden />{g.placed}</p>}
                    </div>
                    {widget?.pin && (
                      <button type="button" aria-label={`${g.add}: ${kind.name}`} onClick={() => addWidget(w)} className={`${on ? 'btn-ghost' : 'btn-primary'} shrink-0`}><Plus size={18} aria-hidden />{g.add}</button>
                    )}
                  </div>
                  {widget && w !== 'day' && (
                    <div role="radiogroup" aria-label={fill(g.colourOf, { name: kind.name })} className="mt-2 flex flex-wrap gap-1.5">
                      {SKINS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          role="radio"
                          aria-checked={skins[w] === s}
                          aria-label={g.skins[s]}
                          title={g.skins[s]}
                          onClick={() => {
                            chooseSkin(w, s);
                            setSkins(widgetSkins());
                            void refresh();
                          }}
                          className="grid size-10 place-items-center rounded-full active:scale-90"
                        >
                          <span className={`grid size-8 place-items-center rounded-full transition-shadow ${skins[w] === s ? 'shadow-[0_0_0_2px_var(--surface-solid),0_0_0_4.5px_var(--ink)]' : 'shadow-[inset_0_0_0_1px_rgb(255_255_255/0.35)]'}`} style={{ background: PAINT[s].back, color: PAINT[s].ink }}>
                            {skins[w] === s && <Check size={17} aria-hidden />}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {widget && <p className="mt-5 flex gap-2.5 text-sm text-muted"><Smartphone size={18} className="mt-0.5 shrink-0" aria-hidden />{g.how}</p>}
      </div>
    </section>
  );
}

// ---- As they will look -----------------------------------------------------------------------------

/** The colours of android/native/res/drawable/skin_*.xml, and of what is written on them (Widgets.java). */
const paint = (a: string, b: string, c: string, dark = false) => ({
  back: `linear-gradient(135deg, ${a}, ${b} 50%, ${c})`, ink: dark ? '#241700' : '#ffffff', pane: dark ? 'rgb(255 255 255 / 0.4)' : 'rgb(0 0 0 / 0.2)', pill: dark ? '#2b1b00' : '#fff', pillInk: dark ? '#fff' : '#1e1b4b', mark: dark ? '#be123c' : '#ffc72e',
});
const PAINT: Record<Skin, ReturnType<typeof paint>> = {
  violet: paint('#4338ca', '#4f46e5', '#7c3aed'),
  rose: paint('#9d174d', '#be123c', '#e11d48'),
  sun: paint('#ffd43b', '#ffc72e', '#ff9f45', true),
  emerald: paint('#065f46', '#047857', '#0d8069'),
  ocean: paint('#2c5866', '#3a6a7a', '#497888'),
  night: paint('#0b1231', '#16173f', '#2a1f63'),
};
const BLOCKS = [
  { icon: Search, back: 'linear-gradient(45deg, #2563eb, #38bdf8)' }, { icon: GraduationCap, back: 'linear-gradient(45deg, #047857, #34d399)' },
  { icon: Layers, back: 'linear-gradient(45deg, #6d28d9, #a78bfa)' }, { icon: NotebookPen, back: 'linear-gradient(45deg, #c2410c, #fb923c)' },
  { icon: AlarmClock, back: 'linear-gradient(45deg, #be123c, #fb7185)' },
];

/** A widget with the person's own exams and sessions in it, as it is on the Home screen now. It is only a picture: the button beside it says what it does. */
function Look({ widget, made, skin }: { widget: Widget; made: Glance | null; skin: Skin | null }) {
  const more = made?.more;
  const p = skin ? PAINT[skin] : null;
  const says = (at?: number) => (at === undefined ? '' : made?.texts[at] ?? '');
  // On an Arabic or Kurdish phone a title in English is wrapped, so that Android keeps it in one piece; here `dir` does that.
  const title = (at?: number) => says(at).replace(/^\u200F?\u2068([^\u2068\u2069]*)\u2069$/, '$1');
  const pick = (list?: number[][]) => list?.findLast((f) => f[0]! <= Date.now()) ?? list?.[0];
  const style: CSSProperties | undefined = p ? { background: p.back, color: p.ink } : undefined;
  const box = (children: ReactNode, padded = true) => (
    <div aria-hidden style={style} className={`relative flex h-36 flex-col overflow-hidden rounded-[26px] shadow-md ${p ? '' : 'border border-line bg-surface-solid text-ink'} ${padded ? 'p-3.5' : ''}`}>{children}</div>
  );
  if (!made || (widget !== 'day' && !more)) return <div aria-hidden style={style} className={`h-36 rounded-[26px] ${p ? 'opacity-80' : 'skeleton'}`} />;

  if (widget === 'day') {
    const f = pick(made.frames)!;
    const rows = String(f[1]).padStart(3, '0').split('').map(Number);
    const look = [{ icon: GraduationCap, tone: 'tone-emerald' }, { icon: CalendarCheck, tone: 'tone-blue' }, { icon: FileText, tone: 'tone-rose' }];
    return box(
      <div className="flex min-h-0 flex-1 flex-col gap-1">
        {rows.map((k) => {
          const { icon: Icon, tone } = look[k]!;
          return (
            <div key={k} className="flex min-h-0 flex-1 items-center gap-2.5 rounded-xl bg-bg-subtle px-2">
              <span className={`${tone} block-icon grid size-7 shrink-0 place-items-center rounded-lg text-white`}><Icon size={17} /></span>
              <span dir="auto" className="line-clamp-1 min-w-0 flex-1 break-all text-sm font-bold rtl:text-right">{title(f[4 + k * 3])}</span>
              <span className="shrink-0 text-xs font-semibold text-muted">{says(f[5 + k * 3])}</span>
            </div>
          );
        })}
      </div>,
    );
  }
  const head = (Icon: typeof Timer, name: string, end?: string) => (
    <div className="relative flex items-center gap-2 text-[13px] font-bold"><Icon size={20} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{name}</span>{end && <span className="shrink-0 font-semibold">{end}</span>}</div>
  );
  const mark = (Icon: typeof Timer) => <Icon size={128} className="absolute -bottom-7 -end-6 opacity-[0.14]" />;

  if (widget === 'count') {
    const f = pick(more!.exams);
    const any = !!f && f.length > 4;
    return box(
      <>
        {mark(FileText)}
        {head(FileText, any ? says(f[4]) : more!.exam)}
        <div className="relative mt-auto flex items-end gap-2">{any && <><b className={`font-black leading-none tabular-nums ${/^\d+$/.test(says(f[2])) ? 'text-5xl' : 'text-3xl'}`}>{says(f[2])}</b><b className="pb-0.5 text-base">{says(f[3])}</b></>}</div>
        <p dir="auto" className="relative mt-1 truncate text-[15px] font-bold leading-tight">{any ? title(f[5]) : more!.none}</p>
        {any && <p className="relative truncate text-[13px]">{says(f[6])}</p>}
      </>,
    );
  }
  if (widget === 'focus') {
    return box(
      <>
        {mark(Timer)}
        {head(Timer, more!.focus.title)}
        <div className="relative mt-2.5 flex flex-1 gap-1.5">
          {more!.focus.lengths.map(([n, name]) => (
            <span key={n} className="flex min-w-0 flex-1 flex-col items-center justify-center rounded-[22px] text-xs font-bold leading-tight" style={{ background: p!.pill, color: p!.pillInk }}><Play size={13} className="shrink-0" /><b className="text-2xl font-black leading-none tabular-nums">{n}</b><span className="max-w-full truncate">{name.replace(String(n), '').trim()}</span></span>
          ))}
        </div>
      </>,
    );
  }
  if (widget === 'week') {
    const from = Math.max(0, more!.week.findLastIndex((d) => d[0]! <= Date.now()));
    const days = more!.week.slice(from, from + 7);
    const today = days[0]!;
    const most = Math.max(60, ...days.map((d) => d[2]!));
    return box(
      <>
        {head(BarChart3, says(more!.weekName), says(today[6]))}
        <div className="mt-2.5 flex min-h-0 flex-1 items-center gap-3.5">
          <div className="grid shrink-0 justify-items-center gap-0.5 text-xs font-bold">
            <ProgressRing value={today[4] ? today[3]! / today[4]! : 0} size={60} stroke={7} label="" from={p!.ink} to={p!.ink} track={`${p!.ink}38`}><span dir="ltr" className="text-[15px] tabular-nums">{today[3]}/{today[4]}</span></ProgressRing>
            {more!.today}
          </div>
          <div className="flex h-full min-w-0 flex-1 gap-1">
            {days.map((d, i) => (
              <div key={d[0]} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-xs font-bold">
                <span className="relative w-full flex-1 overflow-hidden rounded-[9px]" style={{ background: p!.pane }}>
                  <span className="absolute inset-x-0 bottom-0 rounded-[7px]" style={{ background: 'currentColor', opacity: i ? 0.6 : 1, height: d[2] ? `${Math.max(16, (100 * d[2]) / most)}%` : 0 }} />
                  {d[5] === 1 && <span className="absolute inset-x-0 top-1 mx-auto size-2 rounded-full" style={{ background: p!.mark }} />}
                </span>
                <span className="leading-none">{says(d[1])}</span>
              </div>
            ))}
          </div>
        </div>
      </>,
    );
  }
  return box(
    <div className="flex h-full items-center px-1">
      {more!.buttons.slice(0, 5).map((name, i) => {
        const { icon: Icon, back } = BLOCKS[i]!;
        return <span key={name} className="grid min-w-0 flex-1 justify-items-center gap-1.5 text-xs font-bold"><span className="grid size-12 place-items-center rounded-2xl text-white" style={{ background: back }}><Icon size={27} /></span><span className="max-w-full truncate">{name}</span></span>;
      })}
    </div>,
    false,
  );
}
