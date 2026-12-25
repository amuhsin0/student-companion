'use client';

import { AlarmClock, BellOff, Expand, Plus, Smartphone, Trash2 } from '@/components/icons';
import { useEffect, useId, useRef, useState } from 'react';
import {
  MAX_ALARMS, allowScreen, askAppAgain, describeToPhone, followAlarms, onRing, putAlarm, removeAlarm, snoozeRinging, soundFor, stopRinging, switchAlarm, useAlarms, type Alarm, type PhoneTimer,
} from '@/lib/alarm';
import { isPlaying, knownSound, playSound, readySound, stopSound, stopTrying } from '@/lib/sounds';
import { useI18n } from './i18n-provider';
import { SoundPicker, soundTitle } from './sound-picker';
import { Switch } from './ui';

/** Shows something on the phone or computer when the app is not in front, for those who allowed ZANORA's notifications. */
export async function notifyWhenHidden(title: string, body: string, tag: string) {
  try {
    if (document.visibilityState === 'visible' || !('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration('/');
    await reg?.showNotification(title, { body, icon: '/icon-192.png', badge: '/badge.png', tag, data: { link: '/planner' } });
  } catch {
    // The app says it too.
  }
}

/** Keeps the alarms going while the app is open, and shows the one that rings. `timer`: what the phone is told of the focus timer. */
export function AlarmWatch({ timer }: { timer: () => PhoneTimer | null }) {
  const { t, dir, time } = useI18n();
  const ta = t.alarm;
  const { phone, ringing, waiting } = useAlarms();
  const dialog = useRef<HTMLDialogElement>(null);

  // First, so that the words are there when the list is handed to the phone.
  useEffect(() => describeToPhone({ alarm: ta.title, stop: ta.stop, snooze: ta.snooze, missed: ta.missed }, dir === 'rtl', timer), [ta, dir, timer]);
  useEffect(() => followAlarms(), []);
  useEffect(
    () =>
      onRing((sound) => {
        stopTrying();
        // Asked again every other second: a browser may only let it sound after a tap.
        if (!isPlaying()) void playSound('ring', sound, { loop: true });
        navigator.vibrate?.([300, 150, 300]);
      }),
    [],
  );

  // Browsers allow sound only after a tap: any tap on the page will do.
  const fromPage = !phone && (waiting || ringing !== null);
  useEffect(() => {
    if (!fromPage) return;
    window.addEventListener('pointerdown', readySound);
    return () => window.removeEventListener('pointerdown', readySound);
  }, [fromPage]);

  const on = ringing !== null;
  useEffect(() => (on ? stopSound : undefined), [on]);
  useEffect(() => {
    const d = dialog.current;
    if (on && !d?.open) d?.showModal();
    if (!on && d?.open) d.close();
    if (on) void notifyWhenHidden(ringing.label || ta.title, time(new Date()), 'alarm');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each time it rings
  }, [on]);

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-label={ringing?.label || ta.title}
      onClose={stopRinging}
      className="sheet-up m-auto w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-3xl border-0 bg-transparent p-0 text-white shadow-2xl"
    >
      {on && (
        <div className="bg-[linear-gradient(135deg,#0b1a4a,#2f5bea_55%,#6d3beb)] px-6 pb-6 pt-8 text-center">
          <span aria-hidden className="mx-auto grid size-14 animate-bounce place-items-center rounded-full bg-white/15 motion-reduce:animate-none"><AlarmClock size={28} /></span>
          <p dir="ltr" className="mt-4 text-5xl font-extrabold tabular-nums tracking-tight">{time(new Date())}</p>
          <p dir="auto" className="mt-2 text-lg font-semibold">{ringing.label || ta.title}</p>
          <button type="button" autoFocus onClick={stopRinging} className="mt-7 w-full rounded-2xl bg-white py-3.5 text-base font-bold text-[#1d3fbf]">{ta.stop}</button>
          <button type="button" onClick={snoozeRinging} className="mt-2.5 w-full rounded-2xl bg-white/20 py-3 text-sm font-semibold">{ta.snooze}</button>
        </div>
      )}
    </dialog>
  );
}

/** A clock time as the reader's language writes it. */
const at = (hhmm: string) => new Date(2000, 0, 1, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)));

/** The alarms: a list, and a form to add or change one. */
export function AlarmPanel({ adding = false }: { adding?: boolean }) {
  const { t } = useI18n();
  const ta = t.alarm;
  const { alarms, phone } = useAlarms();
  /** The one being changed, or 'new'. */
  const [editing, setEditing] = useState<Alarm | 'new' | null>(adding && alarms.length < MAX_ALARMS ? 'new' : null);

  if (editing) return <Editor key={editing === 'new' ? 'new' : editing.id} alarm={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />;
  return (
    <div>
      {alarms.length > 0 ? (
        <ul className="-mx-1 max-h-[min(22rem,50dvh)] space-y-1.5 overflow-y-auto px-1 py-0.5">
          {alarms.map((a) => <Row key={a.id} a={a} onEdit={() => setEditing(a)} />)}
        </ul>
      ) : (
        <div className="py-6 text-center">
          <span aria-hidden className="mx-auto grid size-14 place-items-center rounded-full bg-bg-subtle text-muted"><AlarmClock size={26} /></span>
          <p className="mt-3 text-sm text-muted">{ta.empty}</p>
        </div>
      )}
      {alarms.length < MAX_ALARMS && (
        <button type="button" onClick={() => setEditing('new')} className="btn-primary mt-4 w-full py-3"><Plus size={20} aria-hidden /> {ta.add}</button>
      )}
      {alarms.length > 0 && !phone?.blocked && <WholeScreen />}
      <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-muted">
        {phone?.blocked ? <BellOff size={17} className="mt-0.5 shrink-0" aria-hidden /> : <Smartphone size={17} className="mt-0.5 shrink-0" aria-hidden />}
        <span>{phone ? (phone.blocked ? ta.blocked : phone.screen?.lock && phone.screen.apps ? ta.screen.on : ta.inPhone) : ta.onlyOpen}</span>
      </p>
    </div>
  );
}

/**
 * Over a locked phone a ringing alarm opens by itself. While the phone is in use Android shows a banner, unless the person lets
 * ZANORA appear on top. That is a page of Android's settings, so it says what to do there.
 */
function WholeScreen() {
  const { t } = useI18n();
  const ts = t.alarm.screen;
  const { phone, askedScreen } = useAlarms();
  if (!phone?.sounds) return null;
  const box = 'mt-3 rounded-2xl border border-line bg-surface p-3 text-start text-xs';
  if (!phone.screen) {
    return <p className={`${box} text-muted`}>{ts.newerApp} <button type="button" onClick={askAppAgain} className="font-bold text-blue underline underline-offset-2">{t.sounds.haveIt}</button></p>;
  }
  const { lock, apps } = phone.screen;
  if (lock && apps) return null;
  return (
    <div className={box}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="tone-amber on-tone grid size-10 shrink-0 place-items-center rounded-xl"><Expand size={21} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-ink">{ts.title}</p>
          <p className="mt-0.5 leading-relaxed text-muted">{lock ? ts.about : ts.lockOff}</p>
          <p className="mt-1.5 leading-relaxed text-ink">{ts.how}</p>
        </div>
      </div>
      <button type="button" onClick={() => allowScreen(lock ? 'apps' : 'lock')} className="btn-primary mt-3 w-full py-2.5 text-sm">{ts.allow}</button>
      {askedScreen && lock && (
        <div className="fade-in mt-3 border-t border-line pt-3">
          <p className="leading-relaxed text-ink">{ts.restricted}</p>
          <button type="button" onClick={() => allowScreen('info')} className="btn-ghost mt-2 px-3 py-2 text-xs">{ts.info}</button>
        </div>
      )}
    </div>
  );
}

function Row({ a, onEdit }: { a: Alarm; onEdit: () => void }) {
  const { t, fill, time, names, parts, list } = useI18n();
  const { phone, own } = useAlarms();
  const ta = t.alarm;
  const id = useId();
  const clock = time(at(a.time));
  const days = a.days.length === 0 ? ta.once : a.days.length === 7 ? ta.everyDay : list(a.days.map((d) => names.daysShort[d]!));
  return (
    <li className="flex items-center gap-1.5 rounded-2xl border border-line bg-surface px-3 py-2">
      <button type="button" aria-label={fill(ta.editAria, { time: clock })} onClick={onEdit} className="min-w-0 flex-1 text-start">
        <span id={id} dir="ltr" className={`block text-2xl font-bold tabular-nums tracking-tight rtl:text-right ${a.on ? 'text-ink' : 'text-muted'}`}>{clock}</span>
        <span className="line-clamp-2 block text-xs text-muted">{parts([a.label, days, phone && !phone.sounds ? null : soundTitle(t, own, knownSound('ring', a.sound))])}</span>
      </button>
      <button type="button" aria-label={fill(ta.deleteAria, { time: clock })} onClick={() => removeAlarm(a.id)} className="grid size-9 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-bg-subtle hover:text-error"><Trash2 size={19} aria-hidden /></button>
      <Switch on={a.on} labelledBy={id} onToggle={() => switchAlarm(a.id, !a.on)} />
    </li>
  );
}

function Editor({ alarm, onClose }: { alarm: Alarm | null; onClose: () => void }) {
  const { t, names } = useI18n();
  const ta = t.alarm;
  const [time, setTime] = useState(alarm?.time ?? '07:00');
  const [days, setDays] = useState<number[]>(alarm?.days ?? []);
  const [label, setLabel] = useState(alarm?.label ?? '');
  const [sound, setSound] = useState(() => (alarm ? knownSound('ring', alarm.sound) : soundFor('last')));
  // One picked in the phone app while this was open.
  const { picked } = useAlarms();
  const before = useRef(picked);
  useEffect(() => {
    if (!picked || picked === before.current) return;
    before.current = picked;
    if (picked.what === 'alarm' && picked.name) setSound(picked.name);
  }, [picked]);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        putAlarm({ id: alarm?.id, time, days, label, sound });
        onClose();
      }}
    >
      <label className="block text-center text-sm font-semibold text-muted">
        {ta.time}
        <input type="time" required dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} className="input mx-auto mt-2 block w-auto px-4 py-2 text-center text-4xl font-extrabold tabular-nums tracking-tight text-ink" />
      </label>
      <fieldset className="mt-5">
        <legend className="text-xs font-semibold text-muted">{ta.repeat}</legend>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {names.daysShort.map((name, d) => {
            const on = days.includes(d);
            return (
              <button key={d} type="button" aria-pressed={on} aria-label={names.days[d]} onClick={() => setDays((was) => (was.includes(d) ? was.filter((x) => x !== d) : [...was, d]))} className={`rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${on ? 'tone-navy text-white' : 'bg-bg-subtle text-muted ring-1 ring-line hover:text-ink'}`}>
                {name}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-muted" aria-live="polite">{days.length === 0 ? ta.once : days.length === 7 ? ta.everyDay : ' '}</p>
      </fieldset>
      <input dir={label ? 'auto' : undefined} aria-label={ta.name} placeholder={ta.name} maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} className="input mt-3 w-full" />
      <SoundPicker what="alarm" label={t.sounds.ringtone} value={sound} onChange={setSound} className="mt-3" />
      <div className="mt-5 flex gap-2">
        <button disabled={!time} className="btn-primary flex-1 py-3">{t.common.save}</button>
        <button type="button" onClick={onClose} className="btn-ghost">{t.common.cancel}</button>
      </div>
    </form>
  );
}
