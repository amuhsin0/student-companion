'use client';

import { SlidersHorizontal } from '@/components/icons';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { NOTIFICATION_LOOK } from './notification-look';
import { announceUnreadChange, notificationsApi, STUDY_LEADS, type NotificationPrefs, type SavedPrefs } from '@/lib/notifications';
import { chooseSound, soundFor, useAlarms } from '@/lib/alarm';
import { useSynced } from '@/lib/changes';
import { usePush } from '@/lib/use-push';
import { useI18n } from './i18n-provider';
import { SoundPicker } from './sound-picker';
import { ErrorNote, IconTile, PanelHead, Skeleton, Switch } from './ui';

const USUAL_QUIET = { from: '22:00', to: '08:00' };

/**
 * Everything there is to choose about notifications: on or off (and on this phone or computer), when study reminders come,
 * exam and assignment reminders, quiet hours, and in the Android app their sound. The same card is in Settings and beside the
 * notifications.
 */
export function NotificationSettings({ uni, onSaved }: { uni: string; onSaved?: (p: SavedPrefs) => void }) {
  const { t, plural, err } = useI18n();
  const tp = t.notifications.prefs;
  const client = useMemo(() => notificationsApi(uni, true), [uni]);
  const [p, setP] = useState<SavedPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    client.prefs().then((x) => { setP(x); setError(null); }).catch((e) => setError(err(e)));
  }, [client, err]);
  useEffect(load, [load]);
  useSynced(load);

  /** Shows the change at once, and puts it back if it could not be saved. */
  const save = async (change: Partial<NotificationPrefs>) => {
    if (!p) return;
    const before = p;
    setP({ ...p, ...change });
    setError(null);
    try {
      const saved = await client.setPrefs(change);
      setP(saved);
      announceUnreadChange();
      onSaved?.(saved);
    } catch (e) {
      setP(before);
      setError(err(e));
    }
  };
  const device = usePush();
  const { phone } = useAlarms();
  /** Switched on, they are also turned on for this phone or computer, if they are not yet: that is what is meant. */
  const toggle = () => {
    if (!p) return;
    if (!p.enabled && (device.state === 'off' || device.state === 'app-blocked')) void device.turnOn();
    void save({ enabled: !p.enabled });
  };
  const lead = (m: number) => (m === 0 ? tp.leadStart : m === 60 ? tp.leadHour : plural(tp.leadMin, m));

  return (
    <section className="card h-fit min-w-0 overflow-hidden" aria-label={tp.title}>
      <PanelHead thing="set-notifications" icon={SlidersHorizontal} tone="rose" title={tp.title} hint={tp.hint} className="px-5 pt-5" />
      {error && <div className="px-5 pt-3"><ErrorNote text={error} onRetry={p ? undefined : load} /></div>}
      {!p ? (
        !error && <div role="status" className="space-y-3 p-5"><span className="sr-only">{t.common.loading}</span><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
      ) : (
        <div className="px-5 pb-5 pt-2">
          <Row label={tp.all} control={(id) => <Switch on={p.enabled} labelledBy={id} onToggle={toggle} />}>
            {p.enabled && <ThisDevice {...device} />}
          </Row>
          {p.enabled && (
            <div className="fade-in divide-y divide-line border-t border-line">
              <Row
                kind="study" label={tp.study} about={p.studyPaused ? tp.studyPaused : tp.studyAbout}
                below={(id) => (
                  <select aria-labelledby={id} value={p.studyLead ?? 'off'} onChange={(e) => void save({ studyLead: e.target.value === 'off' ? null : Number(e.target.value) })} className="input mt-2 w-auto py-1.5 text-xs">
                    <option value="off">{tp.leadOff}</option>
                    {STUDY_LEADS.map((m) => <option key={m} value={m}>{lead(m)}</option>)}
                  </select>
                )}
              />
              <Row kind="exam" label={tp.exams} about={tp.examsAbout} control={(id) => <Switch on={p.exams} labelledBy={id} onToggle={() => void save({ exams: !p.exams })} />} />
              <Row kind="assignment" label={tp.assignments} about={tp.assignmentsAbout} control={(id) => <Switch on={p.assignments} labelledBy={id} onToggle={() => void save({ assignments: !p.assignments })} />} />
              <Row label={tp.quiet} about={tp.quietAbout} control={(id) => <Switch on={!!p.quiet} labelledBy={id} onToggle={() => void save({ quiet: p.quiet ? null : USUAL_QUIET })} />}>
                {p.quiet && <QuietHours value={p.quiet} onSave={(quiet) => void save({ quiet })} />}
              </Row>
              {/* A browser plays its own sound; only the app has one of its own, and it belongs to the phone. */}
              {phone?.push && (
                <div className="py-3">
                  <SoundPicker what="notice" label={t.sounds.notice} value={soundFor('notice')} onChange={(name) => chooseSound('notice', name)} />
                </div>
              )}
            </div>
          )}
          {p.enabled && <p className="border-t border-line pt-3 text-xs text-muted">{tp.limit}</p>}
        </div>
      )}
    </section>
  );
}

function Row({ kind, label, about, control, below, children }: {
  kind?: keyof typeof NOTIFICATION_LOOK; label: string; about?: string; children?: ReactNode;
  /** What sets it, beside the name or under it. Given the name's id, to be labelled by it. */
  control?: (labelId: string) => ReactNode; below?: (labelId: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="py-3">
      <div className={`flex gap-3 ${below ? 'items-start' : 'items-center'}`}>
        {kind && <IconTile {...NOTIFICATION_LOOK[kind]} size="sm" />}
        <div className="min-w-0 flex-1">
          <p id={id} className="text-sm font-medium text-ink">{label}</p>
          {about && <p className="text-xs text-muted">{about}</p>}
          {below?.(id)}
        </div>
        {control?.(id)}
      </div>
      {children}
    </div>
  );
}

/** Two times. Saved when a field is left, or a moment after the last change: a phone's time picker leaves the field in use. */
function QuietHours({ value, onSave }: { value: { from: string; to: string }; onSave: (v: { from: string; to: string }) => void }) {
  const { t } = useI18n();
  const tp = t.notifications.prefs;
  const [v, setV] = useState(value);
  const { from, to } = value;
  useEffect(() => setV({ from, to }), [from, to]);
  const valid = !!v.from && !!v.to && v.from !== v.to;
  const changed = valid && (v.from !== from || v.to !== to);
  const saveRef = useRef(onSave);
  useEffect(() => { saveRef.current = onSave; });
  useEffect(() => {
    if (!changed) return;
    const id = setTimeout(() => saveRef.current(v), 900);
    return () => clearTimeout(id);
  }, [changed, v]);
  const left = () => {
    if (changed) onSave(v);
    else if (!valid) setV(value);
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
      {(['from', 'to'] as const).map((k) => (
        <label key={k} className="inline-flex items-center gap-2 text-xs font-medium text-muted">
          {tp[k]}
          <input type="time" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} onBlur={left} className="input w-auto py-1 text-xs text-ink" />
        </label>
      ))}
    </div>
  );
}

/** Whether this phone or computer shows them, and the button that changes it. */
function ThisDevice({ state, busy, error, turnOn, turnOff }: ReturnType<typeof usePush>) {
  const { t } = useI18n();
  const tp = t.notifications.prefs;
  if (state === 'loading') return null;
  const on = { off: tp.deviceOn, 'app-blocked': tp.deviceSettings, asking: tp.deviceAgain }[state as string];
  return (
    <div className="fade-in mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="min-w-0 flex-[1_1_12rem] text-xs text-muted" role="status">{tp.device[state]}</p>
      {on && <button type="button" disabled={busy} onClick={() => void turnOn()} className={`${state === 'asking' ? 'btn-ghost' : 'btn-primary'} px-3 py-1.5 text-xs`}>{on}</button>}
      {state === 'on' && <button type="button" disabled={busy} onClick={() => void turnOff()} className="rounded-lg px-2 py-1 text-xs font-semibold text-muted transition-colors hover:bg-bg-subtle hover:text-ink">{tp.deviceOff}</button>}
      {error && <p className="basis-full text-xs text-error" role="alert">{error}</p>}
    </div>
  );
}
