'use client';

import { AlarmClock, Coffee, Pause, Play, Plus, Timer, type IconType } from '@/components/icons';
import { useEffect, useState, type ReactNode } from 'react';
import { useAlarms } from '@/lib/alarm';
import { clock } from '@/lib/files';
import { lastMinutes, leftOf, openAlarms, openFocus, pauseFocus, resumeFocus, startNow, useFocus } from '@/lib/focus';
import { nameOf, useTicking } from './focus-timer';
import { useI18n } from './i18n-provider';
import { PanelHead } from './ui';

/** The focus timer and the alarm in one box on the dashboard: what is running or rings next, a button for the usual thing, and a tap for the rest. */
export function FocusBox({ uni, className = '' }: { uni: string; className?: string }) {
  const { t } = useI18n();
  return (
    <section aria-label={t.alarm.box} className={`card p-4 sm:p-5 ${className}`}>
      <PanelHead icon={AlarmClock} title={t.alarm.box} hint={t.alarm.boxHint} />
      <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:gap-3.5">
        <FocusSide uni={uni} />
        <AlarmSide />
      </div>
    </section>
  );
}

/** One half: a block of colour. The whole block opens the panel; its button lies on top. */
function Side({ tone, icon: Icon, label, big, small, open, openLabel, children }: {
  tone: string; icon: IconType; label: string; big: ReactNode; small: string; open: () => void; openLabel: string; children: ReactNode;
}) {
  return (
    <div className={`tone-${tone} color-block group flex min-w-0 flex-col p-3 sm:p-5`}>
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
        <Icon size={104} className="block-mark absolute -end-5 -top-5" />
      </span>
      <button type="button" aria-label={openLabel} onClick={open} className="absolute inset-0 rounded-[inherit]" />
      <span className="pointer-events-none flex items-center gap-2 text-sm font-bold leading-tight">
        <span aria-hidden className="block-icon grid size-9 shrink-0 place-items-center rounded-xl"><Icon size={21} /></span>
        <span className="min-w-0">{label}</span>
      </span>
      <span className="pointer-events-none mt-2.5 text-[clamp(1.35rem,7.4vw,1.7rem)] font-extrabold leading-tight tracking-tight tabular-nums sm:text-4xl">{big}</span>
      <span className="pointer-events-none mb-3 line-clamp-2 min-h-8 text-xs font-semibold leading-snug">{small}</span>
      <div className="relative mt-auto">{children}</div>
    </div>
  );
}

const SUN = 'btn-sun w-full !gap-1 whitespace-nowrap !px-1 !py-2.5 !text-[0.8125rem] sm:!gap-1.5 sm:!text-sm';
/** The minutes, or AM and PM, beside a big number. */
const UNIT = 'text-sm font-bold tracking-normal sm:text-xl';

function FocusSide({ uni }: { uni: string }) {
  const { t } = useI18n();
  const tf = t.focus;
  const s = useFocus();
  const going = s.phase === 'running' || s.phase === 'paused';
  useTicking(s.phase === 'running');
  // Kept on this device, so it is read once the page is there.
  const [minutes, setMinutes] = useState(50);
  useEffect(() => setMinutes(lastMinutes()), [s.phase]);
  if (going) {
    const running = s.phase === 'running';
    return (
      <Side
        tone="navy" icon={s.kind === 'break' ? Coffee : Timer} label={tf.title} openLabel={tf.show} open={() => openFocus()}
        big={<span role="timer" dir="ltr">{clock(Math.ceil(leftOf(s) / 1000))}</span>} small={running ? nameOf(s, tf.breakName) : tf.paused}
      >
        <button type="button" onClick={running ? pauseFocus : resumeFocus} className={SUN}>
          {running ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}{running ? tf.pause : tf.resume}
        </button>
      </Side>
    );
  }
  return (
    <Side tone="navy" icon={Timer} label={tf.title} openLabel={t.alarm.setTimer} open={() => openFocus()} big={<>{minutes} <span className={UNIT}>{t.common.min.replace('{n}', '').trim()}</span></>} small={t.alarm.tapToChange}>
      <button type="button" onClick={() => startNow({ uni, title: tf.studying }, minutes)} className={SUN}><Play size={16} aria-hidden className="max-[339px]:hidden" />{tf.start}</button>
    </Side>
  );
}

function AlarmSide() {
  const { t, time, names, parts, list } = useI18n();
  const ta = t.alarm;
  const { alarms } = useAlarms();
  const next = alarms.filter((a) => a.on).sort((a, b) => a.at - b.at)[0];
  const days = !next || next.days.length === 0 ? ta.once : next.days.length === 7 ? ta.everyDay : list(next.days.map((d) => names.daysShort[d]!));
  const [at, half] = next ? time(new Date(next.at)).split(/\s/) : [];
  return (
    <Side
      tone="violet" icon={AlarmClock} label={next ? ta.next : ta.title} openLabel={ta.all} open={() => openAlarms()}
      big={next ? <span dir="ltr">{at}{half && <span className={UNIT}> {half}</span>}</span> : <span aria-hidden>--:--</span>} small={next ? parts([next.label, days]) : ta.empty}
    >
      <button type="button" aria-label={ta.add} onClick={() => openAlarms(true)} className={SUN}><Plus size={16} aria-hidden />{ta.addShort}</button>
    </Side>
  );
}
