'use client';

import { AlarmClock, BellOff, Check, Coffee, Minus, Pause, Play, Plus, Square, Timer, X } from '@/components/icons';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { RAN, allowQuiet, askAppAgain, chooseQuiet, chooseSound, soundFor, useAlarms } from '@/lib/alarm';
import { celebrate } from '@/lib/celebrate';
import { clock } from '@/lib/files';
import {
  BREAK_PRESETS, FOCUS_PRESETS, MAX_MINUTES, MIN_MINUTES, addMinutes, canHoldScreen, canKeep, closeFocus, closeFocusPanel, finishFocus, followFocus,
  lastMinutes, leftOf, onFocusEnd, openFocus, pauseFocus, resumeFocus, runningTimer, saveFocus, showTab, startFocus, takeRan, useFocus,
  useFocusPanel, type FocusDraft, type FocusState, type FocusTarget,
} from '@/lib/focus';
import { latinDigits } from '@/lib/i18n/format';
import { currentUniversity } from '@/lib/me';
import { plannerApi, type Course, type PlanItem } from '@/lib/planner';
import { useRecorder } from '@/lib/recorder';
import { playSound, readySound, stopSound } from '@/lib/sounds';
import { AlarmPanel, AlarmWatch, notifyWhenHidden } from './alarm-panel';
import { useAuth } from './auth-provider';
import { useI18n } from './i18n-provider';
import { SoundPicker } from './sound-picker';
import { ProgressRing, Segmented, Switch } from './ui';

type Going = Extract<FocusState, { phase: 'running' | 'paused' }>;

/**
 * The panel with the focus timer and the alarms and, while the timer runs with the panel closed, a small pill that floats over
 * every screen. Opened with openFocus() from a session of the plan, the planner or the dashboard, or with openAlarms().
 */
export function FocusTimer() {
  const { t } = useI18n();
  const tf = t.focus;
  const { user } = useAuth();
  const s = useFocus();
  const { open, tab, draft, adding } = useFocusPanel();
  const recorder = useRecorder();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => followFocus(user.id), [user.id]);
  // What was started on the Home screen goes on here, once nothing else is in the way.
  useEffect(() => {
    const take = () => void takeRan(tf.studying).catch(() => {});
    take();
    window.addEventListener(RAN, take);
    return () => window.removeEventListener(RAN, take);
  }, [user.id, s.phase, tf]);
  /** The end of the timer, as the phone is told of it. */
  const phoneTimer = useCallback(() => {
    const r = runningTimer();
    return r && (r.kind === 'focus' ? { at: r.at, title: tf.timeUp, body: tf.timeUpNotice, quiet: true, what: r.title, label: tf.title } : { at: r.at, title: tf.breakOver, body: tf.breakOverBody, what: tf.breakName, label: tf.breakName });
  }, [tf]);
  useEffect(
    () =>
      onFocusEnd((kind) => {
        // Until it is over, or the person is here: any tap makes it quiet.
        void playSound('ring', soundFor('timer'), { most: 15 });
        window.addEventListener('pointerdown', stopSound, { once: true });
        navigator.vibrate?.([200, 100, 200]);
        void notifyWhenHidden(kind === 'focus' ? tf.timeUp : tf.breakOver, kind === 'focus' ? tf.timeUpNotice : tf.breakOverBody, 'focus-timer');
      }),
    [tf],
  );
  // After a reload the bell needs a tap again before it may ring: any tap will do.
  const running = s.phase === 'running';
  useEffect(() => {
    if (!running) return;
    window.addEventListener('pointerdown', readySound, { once: true });
    return () => window.removeEventListener('pointerdown', readySound);
  }, [running]);

  useEffect(() => {
    const d = dialog.current;
    if (open && !d?.open) d?.showModal();
    if (!open && d?.open) d.close();
  }, [open]);

  const going = s.phase === 'running' || s.phase === 'paused';
  const over = s.phase === 'ended' || s.phase === 'saved';
  return (
    <>
      <AlarmWatch timer={phoneTimer} />
      <dialog
        ref={dialog}
        aria-label={tab === 'alarm' ? t.alarm.title : tf.title}
        onClose={closeFocusPanel}
        onClick={(e) => e.target === dialog.current && closeFocusPanel()}
        className="glass-float sheet-up m-auto w-[min(26rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl p-0 text-ink open:flex"
      >
        {open && (
          // It scrolls inside, so that the lit rim stays round the edge.
          <div className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6">
            <div className="mb-5 flex items-center justify-between gap-2.5">
              <Segmented
                tabs
                label={t.alarm.tabs}
                value={tab}
                onChange={showTab}
                options={[{ id: 'timer', label: t.alarm.timerTab, icon: Timer }, { id: 'alarm', label: t.alarm.title, icon: AlarmClock }]}
              />
              <button type="button" aria-label={t.common.close} onClick={closeFocusPanel} className="rounded-lg p-1.5 text-muted hover:bg-bg-subtle hover:text-ink"><X size={21} aria-hidden /></button>
            </div>
            {tab === 'alarm' ? <AlarmPanel key={String(adding)} adding={adding} /> : going ? <Clock s={s} /> : over ? <Over s={s} /> : <Setup draft={draft} />}
          </div>
        )}
      </dialog>

      {!open && s.phase !== 'idle' && (
        <section
          aria-label={tf.title}
          // The page leaves room under it to scroll clear of this (see the app's layout).
          data-floating
          // The voice recorder's bar has the bottom place: while it shows, this one sits at the top.
          className={`glass-float fade-in fixed z-40 ${going ? 'end-3 rounded-full p-1.5 md:end-6' : 'inset-x-3 rounded-[24px] p-3.5 md:inset-x-auto md:end-6 md:w-[25rem]'} ${
            recorder.phase === 'idle' ? 'bottom-[calc(6.25rem+env(safe-area-inset-bottom))] md:bottom-6' : 'top-20 md:top-24'
          }`}
        >
          {going ? <Pill s={s} /> : over && <Over s={s} />}
        </section>
      )}
    </>
  );
}

/** Redraws a few times a second while the clock runs. */
export function useTicking(on: boolean) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [on]);
}

// ---- Setting it ------------------------------------------------------------------------------------

/**
 * A length in minutes: tap a usual one, or type or step to any other. `value` is 0 while the box is empty or holds something
 * that is not a length.
 */
export function MinutesPicker({ value, onChange, min = MIN_MINUTES, max = MAX_MINUTES, large = false }: { value: number; onChange: (n: number) => void; min?: number; max?: number; large?: boolean }) {
  const { t, fill } = useI18n();
  const tf = t.focus;
  const [text, setText] = useState(value ? String(value) : '');
  const pick = (n: number) => {
    const next = Math.min(max, Math.max(min, n));
    setText(String(next));
    onChange(next);
  };
  const type = (raw: string) => {
    const digits = latinDigits(raw).replace(/\D/g, '').slice(0, 3);
    setText(digits);
    const n = Number(digits);
    onChange(n >= min && n <= max ? n : 0);
  };
  const step = `grid shrink-0 place-items-center rounded-xl border border-line bg-surface text-muted transition-colors hover:border-blue/40 hover:text-ink ${large ? 'size-12' : 'size-9'}`;
  const chips = (
    <div role="group" aria-label={tf.usual} className={large ? 'mx-auto grid max-w-80 grid-cols-5 gap-1.5' : 'flex flex-wrap gap-1.5'}>
      {FOCUS_PRESETS.map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={value === n}
          aria-label={fill(t.common.min, { n })}
          onClick={() => pick(n)}
          className={`rounded-xl font-semibold tabular-nums transition-colors ${large ? 'px-1 py-2.5 text-base' : 'px-3 py-1.5 text-xs'} ${value === n ? 'tone-navy text-white' : 'bg-bg-subtle text-muted ring-1 ring-line hover:text-ink'}`}
        >
          {large ? n : fill(t.common.min, { n })}
        </button>
      ))}
    </div>
  );
  return (
    <div className={large ? 'space-y-4' : 'flex flex-wrap items-center gap-2'}>
      <div className={`flex items-center gap-2 ${large ? 'justify-center' : ''}`}>
        <button type="button" aria-label={tf.less} onClick={() => pick((value || min) - 5)} className={step}><Minus size={large ? 23 : 18} aria-hidden /></button>
        <input
          dir="ltr"
          inputMode="numeric"
          autoComplete="off"
          aria-label={tf.minutes}
          aria-invalid={value === 0}
          value={text}
          onChange={(e) => type(e.target.value)}
          onFocus={(e) => e.target.select()}
          className={large ? 'w-28 rounded-2xl bg-transparent text-center text-6xl font-extrabold tabular-nums tracking-tight text-ink focus:outline-none focus-visible:ring-4 focus-visible:ring-blue/20' : 'input w-16 text-center font-semibold tabular-nums'}
        />
        <button type="button" aria-label={tf.more} onClick={() => pick((value || 0) + 5)} className={step}><Plus size={large ? 23 : 18} aria-hidden /></button>
      </div>
      {large && <p className="!mt-1 text-center text-xs font-semibold text-muted" aria-live="polite">{value ? tf.minutes : fill(tf.range, { min, max })}</p>}
      {chips}
    </div>
  );
}

function Setup({ draft }: { draft: FocusDraft }) {
  const { t, fill } = useI18n();
  const tf = t.focus;
  const [minutes, setMinutes] = useState(() => draft.minutes ?? lastMinutes());
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  const [items, setItems] = useState<PlanItem[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  /** '' for anything else, 'i' + a session's id, or 'c' + a course's id. */
  const [what, setWhat] = useState(draft.target?.itemId ? `i${draft.target.itemId}` : '');
  const [name, setName] = useState(draft.target?.itemId ? '' : draft.target?.title ?? '');

  useEffect(() => {
    let live = true;
    void currentUniversity().then(async (u) => {
      if (!live) return;
      setUni(u);
      if (!u) return;
      const planner = plannerApi(u);
      // Without them the timer still works: only the choices are missing.
      const [plan, list] = await Promise.all([planner.plan().catch(() => null), planner.courses().catch(() => [])]);
      if (!live) return;
      setItems(plan ? plan.items.filter((x) => x.date === plan.today && !x.done) : []);
      setCourses(list);
    });
    return () => {
      live = false;
    };
  }, []);

  // The session it was opened from is offered before the plan has loaded, and even when it is on another day.
  const given = draft.target?.itemId && !items.some((x) => x.id === draft.target!.itemId) ? draft.target : null;
  const target = (): FocusTarget => {
    const to = uni ?? null;
    const item = items.find((x) => `i${x.id}` === what);
    if (item) return { uni: to, title: item.title, itemId: item.id, courseId: item.courseId };
    if (given && what === `i${given.itemId}`) return { uni: to, ...given };
    const course = courses.find((c) => `c${c.id}` === what);
    return { uni: to, title: (name.trim() || course?.title || tf.studying).slice(0, 160), ...(course ? { courseId: course.id } : {}) };
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (minutes && uni !== undefined) startFocus(target(), minutes);
      }}
    >
      <p className="mb-1 text-center text-sm font-semibold text-muted">{tf.howLong}</p>
      <MinutesPicker large value={minutes} onChange={setMinutes} />
      <label className="mt-5 block text-xs font-semibold text-muted">
        {tf.what}
        <select
          value={what}
          onChange={(e) => {
            setWhat(e.target.value);
            const item = items.find((x) => `i${x.id}` === e.target.value);
            if (item) setName('');
          }}
          className="input mt-1.5 w-full font-normal"
        >
          <option value="">{tf.anything}</option>
          {(given || items.length > 0) && (
            <optgroup label={tf.today}>
              {given && <option value={`i${given.itemId}`}>{given.title}</option>}
              {items.map((x) => <option key={x.id} value={`i${x.id}`}>{x.start} · {x.title}</option>)}
            </optgroup>
          )}
          {courses.length > 0 && (
            <optgroup label={tf.courses}>
              {courses.map((c) => <option key={c.id} value={`c${c.id}`}>{c.title}</option>)}
            </optgroup>
          )}
        </select>
      </label>
      {!what.startsWith('i') && (
        <input dir={name ? 'auto' : undefined} aria-label={tf.name} placeholder={tf.namePlaceholder} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} className="input mt-2 w-full" />
      )}
      <TimerSound />
      <QuietPhone className="mt-3" />
      <button disabled={!minutes || uni === undefined} className="btn-primary mt-5 w-full py-3 text-base">
        <Play size={21} aria-hidden /> {minutes ? fill(tf.startFor, { time: fill(t.common.min, { n: minutes }) }) : tf.start}
      </button>
    </form>
  );
}

/** What rings when the time is up. Kept for the next timers too. */
function TimerSound() {
  const { t } = useI18n();
  const { phone } = useAlarms();
  // An app from before there were sounds rings with the phone's own.
  if (phone && !phone.sounds) return null;
  return <SoundPicker what="timer" label={t.sounds.timer} value={soundFor('timer')} onChange={(name) => chooseSound('timer', name)} className="mt-3" />;
}

/**
 * Do Not Disturb while the student focuses, in the Android app: a website cannot make a phone quiet. Android asks once whether
 * the app may, on a page of its settings, so that is said before they are sent there.
 */
function QuietPhone({ className }: { className: string }) {
  const { t } = useI18n();
  const tq = t.quiet;
  const { phone, quiet } = useAlarms();
  const [asking, setAsking] = useState(false);
  const id = useId();
  // The oldest apps are told about the newer one by the line above this one.
  if (!phone?.sounds) return null;
  const box = `rounded-2xl border border-line bg-surface text-start ${className}`;
  if (phone.quiet === undefined) {
    return <p className={`${box} p-3 text-xs text-muted`}>{tq.newerApp} <button type="button" onClick={askAppAgain} className="font-bold text-blue underline underline-offset-2">{t.sounds.haveIt}</button></p>;
  }
  return (
    <div className={box}>
      <div className="flex items-center gap-3 px-3 py-2">
        <span aria-hidden className="tone-blue on-tone grid size-10 shrink-0 place-items-center rounded-xl"><BellOff size={22} /></span>
        <span className="min-w-0 flex-1">
          <span id={id} className="block text-sm font-bold text-ink">{tq.title}</span>
          <span className="block text-xs text-muted">{tq.about}</span>
        </span>
        <Switch on={quiet} labelledBy={id} onToggle={() => (phone.quiet ? chooseQuiet(!quiet) : setAsking(!asking))} />
      </div>
      {asking && !phone.quiet && (
        <div className="fade-in border-t border-line p-3">
          <p className="text-xs text-ink">{tq.allow}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" onClick={allowQuiet} className="btn-primary px-3 py-2 text-xs">{tq.open}</button>
            <button type="button" onClick={() => setAsking(false)} className="btn-ghost px-3 py-2 text-xs">{t.common.notNow}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- While it runs ----------------------------------------------------------------------------------

const GHOST = 'inline-flex items-center justify-center gap-1.5 rounded-xl bg-bg-subtle px-3 py-2 text-sm font-semibold text-ink ring-1 ring-line transition-colors hover:ring-blue/40';

function Controls({ s }: { s: Going }) {
  const { t } = useI18n();
  const tf = t.focus;
  return (
    <div className="flex gap-2">
      {s.phase === 'running' ? (
        <button type="button" onClick={pauseFocus} className="btn-primary flex-1"><Pause size={18} aria-hidden />{tf.pause}</button>
      ) : (
        <button type="button" onClick={resumeFocus} className="btn-primary flex-1"><Play size={18} aria-hidden />{tf.resume}</button>
      )}
      <button type="button" aria-label={tf.addFiveAria} onClick={() => addMinutes(5)} className={GHOST}>{tf.addFive}</button>
      <button type="button" onClick={finishFocus} className={GHOST}><Square size={16} aria-hidden className="max-[339px]:hidden" />{tf.finish}</button>
    </div>
  );
}

export const nameOf = (s: { kind: 'focus' | 'break'; target: FocusTarget }, breakName: string) => (s.kind === 'break' ? breakName : s.target.title);

function Clock({ s }: { s: Going }) {
  const { t, fill } = useI18n();
  const tf = t.focus;
  const { phone } = useAlarms();
  useTicking(s.phase === 'running');
  const left = leftOf(s);
  const time = clock(Math.ceil(left / 1000));
  return (
    <div className="text-center">
      <div className="grid place-items-center">
        <ProgressRing value={left / s.totalMs} size={224} stroke={14} track="var(--bg-subtle)" from="var(--fill-1)" to="var(--fill-2)" label={fill(tf.left, { time })}>
          <div>
            <p role="timer" dir="ltr" className="text-5xl font-extrabold tabular-nums tracking-tight text-ink">{time}</p>
            <p className="mt-1 text-xs font-semibold text-muted">{s.phase === 'paused' ? tf.paused : fill(tf.of, { time: fill(t.common.min, { n: Math.round(s.totalMs / 60_000) }) })}</p>
          </div>
        </ProgressRing>
      </div>
      <p dir="auto" className="mb-4 mt-4 line-clamp-2 font-semibold text-ink">{nameOf(s, tf.breakName)}</p>
      <Controls s={s} />
      {s.kind === 'focus' && <QuietPhone className="mt-3" />}
      <p className="mt-3 text-xs text-muted">{tf.goesOn}{phone ? ` ${t.alarm.timerRings}${phone.screen && phone.shows ? ` ${t.alarm.timerShown}` : ''}` : canHoldScreen() ? ` ${tf.screenOn}` : ''}</p>
    </div>
  );
}

/** Small on purpose: it is on screen for as long as the student studies. */
function Pill({ s }: { s: Going }) {
  const { t } = useI18n();
  const tf = t.focus;
  const running = s.phase === 'running';
  useTicking(running);
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => openFocus()} aria-label={tf.show} title={nameOf(s, tf.breakName)} className="flex items-center gap-2.5 rounded-full pe-2">
        <span aria-hidden className={`grid size-9 shrink-0 place-items-center rounded-full text-white ${running ? 'tone-navy' : 'bg-muted'}`}>{s.kind === 'break' ? <Coffee size={20} /> : <Timer size={20} />}</span>
        <span role="timer" dir="ltr" className={`text-lg font-bold tabular-nums ${running ? 'text-ink' : 'text-muted'}`}>{clock(Math.ceil(leftOf(s) / 1000))}</span>
      </button>
      <button type="button" aria-label={running ? tf.pause : tf.resume} onClick={running ? pauseFocus : resumeFocus} className="grid size-9 place-items-center rounded-full text-ink transition-colors hover:bg-bg-subtle">
        {running ? <Pause size={20} aria-hidden /> : <Play size={20} aria-hidden />}
      </button>
    </div>
  );
}

// ---- When it is over --------------------------------------------------------------------------------

function Over({ s }: { s: Extract<FocusState, { phase: 'ended' | 'saved' }> }) {
  const { t, fill, err } = useI18n();
  const tf = t.focus;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const leave = () => {
    closeFocus();
    closeFocusPanel();
  };

  if (s.phase === 'saved') {
    return (
      <div role="status">
        <p className="flex items-center gap-2 font-bold text-ink"><span aria-hidden className="grid size-7 place-items-center rounded-full bg-success-fill text-white"><Check size={18} /></span>{tf.saved}</p>
        <p className="mb-2 mt-3 text-sm text-muted">{tf.takeBreak}</p>
        <div className="flex flex-wrap gap-2">
          {BREAK_PRESETS.map((n) => (
            <button key={n} type="button" onClick={() => startFocus(s.target, n, 'break')} className={GHOST}><Coffee size={17} aria-hidden />{fill(t.common.min, { n })}</button>
          ))}
          <button type="button" onClick={leave} className="btn-ghost ms-auto">{t.common.notNow}</button>
        </div>
      </div>
    );
  }
  if (s.kind === 'break') {
    return (
      <div role="alert">
        <p className="font-bold text-ink">{tf.breakOver}</p>
        <p className="mt-0.5 text-sm text-muted">{tf.breakOverBody}</p>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => { closeFocus(); openFocus(); }} className="btn-primary flex-1"><Play size={18} aria-hidden />{tf.again}</button>
          <button type="button" onClick={leave} className="btn-ghost">{t.common.notNow}</button>
        </div>
      </div>
    );
  }

  const session = !!s.target.itemId;
  const keep = canKeep(s);
  const time = fill(t.common.min, { n: s.minutes });
  return (
    <div ref={box} role="alert">
      <p className="text-lg font-bold text-ink">{s.early ? tf.stopped : tf.timeUp}</p>
      <p className="mt-0.5 text-sm text-muted">{fill(tf.youFocused, { time })} {session ? fill(tf.finishedQ, { title: s.target.title }) : !keep && s.target.uni ? tf.tooShort : ''}</p>
      {error && <p className="mt-2 text-sm text-error">{error}</p>}
      <div className="mt-3 flex gap-2">
        {keep && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const from = box.current;
                await saveFocus();
                celebrate(from, { count: 30 });
              } catch (e) {
                setError(err(e));
              } finally {
                setBusy(false);
              }
            }}
            className="btn-primary flex-1"
          >
            <Check size={18} aria-hidden />{busy ? t.common.saving : session ? tf.markDone : fill(tf.saveTime, { time })}
          </button>
        )}
        <button type="button" disabled={busy} onClick={leave} className={keep ? 'btn-ghost' : 'btn-primary flex-1'}>{session ? tf.notYet : keep ? tf.dontSave : t.common.close}</button>
      </div>
    </div>
  );
}
