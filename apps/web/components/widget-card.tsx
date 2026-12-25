'use client';

import { useEffect, useState } from 'react';
import { LayoutGrid } from '@/components/icons';
import { addWidget, askAppAgain, showOnWidget, useAlarms } from '@/lib/alarm';
import { makeGlance, type GlanceWords } from '@/lib/glance';
import { currentUniversity } from '@/lib/me';
import { PLAN_CHANGED, addDays, plannerApi } from '@/lib/planner';
import { useI18n, type I18n } from './i18n-provider';
import { PanelHead } from './ui';

function words({ t, dir, fill, plural, day }: I18n): GlanceWords {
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
  };
}

/** Works out what the widget is to show, and leaves it for the phone. */
async function refreshGlance(i18n: I18n) {
  const uni = await currentUniversity();
  if (!uni) return;
  const planner = plannerApi(uni);
  // From yesterday, whatever the time zone. Three weeks, so that the last days have a next session too.
  const from = addDays(new Date().toISOString().slice(0, 10), -1);
  const [plan, courses, assessments, fixed] = await Promise.all([planner.plan(from, addDays(from, 21)), planner.courses(), planner.assessments(), planner.fixedEvents()]);
  showOnWidget(makeGlance({ plan, courses, assessments, fixed }, words(i18n)));
}

const AGAIN = 20 * 60_000;

/** Keeps the widget on the Home screen up to date while the app is open. Without a widget it does nothing. */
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

/** In Settings, in the Android app: puts the widget on the Home screen. */
export function WidgetCard() {
  const i18n = useI18n();
  const g = i18n.t.glance;
  const { phone } = useAlarms();
  const widget = phone?.glance;
  const [here, setHere] = useState(false);
  // Ready before the tap: the app can only be opened in it.
  useEffect(() => {
    if (widget) refreshGlance(i18n).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, not after each hand-over
  }, [!!widget, i18n]);
  if (!phone) return null;
  return (
    <section className="card h-fit min-w-0 overflow-hidden" aria-label={g.title}>
      <PanelHead thing="set-widget" icon={LayoutGrid} tone="violet" title={g.title} hint={g.about} className="px-5 pt-5" />
      <div className="px-5 pb-5 pt-4">
      {!widget ? (
        <p className="text-sm text-muted">{g.newerApp} <button type="button" onClick={askAppAgain} className="font-bold text-blue underline underline-offset-2">{i18n.t.sounds.haveIt}</button></p>
      ) : (
        <>
          {widget.placed > 0 && <p className="mb-3 text-sm font-semibold text-ink">{g.placed}</p>}
          {widget.pin && (
            <button type="button" onClick={() => { setHere(true); addWidget(); }} className={widget.placed ? 'btn-ghost' : 'btn-primary'}>{widget.placed ? g.another : g.add}</button>
          )}
          {/* On phones where the app cannot do it, and for those who were not asked after all. */}
          {(!widget.pin || here) && <p className={`text-sm text-muted ${widget.pin ? 'mt-3' : ''}`}>{g.how}</p>}
        </>
      )}
      </div>
    </section>
  );
}
