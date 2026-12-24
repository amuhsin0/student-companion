'use client';

import { ChevronDown, FolderOpen, LoaderCircle, Pause, Play, Smartphone, Volume2 } from '@/components/icons';
import { useEffect, useId, useRef, useState } from 'react';
import { addOwnSound, askAppAgain, pickInApp, useAlarms, type SoundUse } from '@/lib/alarm';
import type { Messages } from '@/lib/i18n/messages/en';
import {
  NOTICE_SOUNDS, PHONE_SOUND, RINGTONES, SOUND_SET, inSet, isOwn, keepOwnSound, stopTrying, trySound, usePlaying, type OwnSound, type SoundName,
} from '@/lib/sounds';
import { useI18n } from './i18n-provider';

/** What a sound is called: one of ZANORA's in the person's language, one of their own by its title. */
export const soundTitle = (t: Messages, own: OwnSound[], name: SoundName) =>
  isOwn(name) ? own.find((o) => o.id === name)?.title || t.sounds.own : t.sounds.names[name as keyof Messages['sounds']['names']];

const CHOICE = 'flex min-w-0 items-center gap-2 rounded-xl px-2.5 py-2.5 max-[340px]:gap-1 max-[340px]:px-2 text-start text-sm font-semibold leading-tight transition-colors';
const FROM = `${CHOICE} cursor-pointer border border-dashed border-line text-ink hover:border-blue/50 focus-within:border-blue`;

/**
 * Chooses a sound: a line with the one in use, which opens the list. Tapping a sound chooses it and plays it; tapping it again
 * makes it quiet. Below ZANORA's own are the ways to take one from the device: in the app one of the phone's ringtones or an
 * audio file, in a browser a file. In an app from before there were sounds it says that a newer one is needed.
 */
export function SoundPicker({ what, label, value, onChange, className = '' }: {
  what: SoundUse; label: string; value: SoundName; onChange: (name: SoundName) => void; className?: string;
}) {
  const { t } = useI18n();
  const ts = t.sounds;
  const kind = what === 'notice' ? 'notice' : 'ring';
  const { phone, own, picked } = useAlarms();
  const isPlaying = usePlaying();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'big' | 'bad' | null>(null);
  const list = useId();
  useEffect(() => stopTrying, []);
  // The app's answer, when it came while this was open.
  const before = useRef(picked);
  useEffect(() => {
    if (!picked || picked === before.current) return;
    before.current = picked;
    if (picked.what === what) setFailed(picked.error ?? null);
  }, [picked, what]);

  if (phone && !phone.sounds) {
    return (
      <div className={`rounded-2xl border border-line bg-surface p-3 text-xs text-muted ${className}`}>
        <p>{ts.newerApp}</p>
        <button type="button" onClick={askAppAgain} className="mt-1.5 rounded-full bg-blue-pale px-3 py-1.5 font-bold text-blue">{ts.haveIt}</button>
      </div>
    );
  }
  const names: SoundName[] = [
    ...(kind === 'ring' ? RINGTONES : NOTICE_SOUNDS).filter((name) => inSet(name, Number(phone?.sounds ?? SOUND_SET))),
    ...(phone ? [PHONE_SOUND] as const : []),
    ...own.filter((o) => o.kind === kind).map((o) => o.id),
  ];

  async function fromFile(file: File | undefined) {
    if (!file) return;
    stopTrying();
    setFailed(null);
    setBusy(true);
    try {
      const sound = await keepOwnSound(file);
      addOwnSound(sound);
      onChange(sound.id);
      trySound(kind, sound.id);
    } catch (e) {
      setFailed(e instanceof Error && e.message === 'big' ? 'big' : 'bad');
    } finally {
      setBusy(false);
    }
  }
  function fromApp(from: 'tones' | 'file') {
    stopTrying();
    setFailed(null);
    pickInApp(what, from, label);
  }

  return (
    <div className={`overflow-hidden rounded-2xl border border-line bg-surface ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        onClick={() => {
          if (open) stopTrying();
          setOpen(!open);
        }}
        className="flex w-full items-center gap-3 px-3 py-2 text-start"
      >
        <span aria-hidden className="tone-violet on-tone grid size-10 shrink-0 place-items-center rounded-xl"><Volume2 size={22} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-muted">{label}</span>
          <span className="block truncate text-sm font-bold text-ink"><bdi>{soundTitle(t, own, value)}</bdi></span>
        </span>
        <ChevronDown size={18} aria-hidden className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={list} role="group" aria-label={label} className="fade-in border-t border-line p-2">
          <div className="grid grid-cols-2 gap-1.5">
            {names.map((name) => {
              const on = name === value;
              // What is on the phone, and not in this page, can only be heard there.
              const here = name !== PHONE_SOUND && !(phone && isOwn(name));
              const sounds = here && isPlaying(kind, name);
              const Icon = !here ? Smartphone : sounds ? Pause : Play;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    onChange(name);
                    if (sounds || !here) stopTrying();
                    else trySound(kind, name);
                  }}
                  className={`${CHOICE} last:odd:col-span-2 ${on ? 'tone-navy text-white' : 'bg-bg-subtle text-ink ring-1 ring-line hover:ring-blue/40'}`}
                >
                  <Icon size={17} aria-hidden className={`shrink-0 ${sounds ? 'animate-pulse motion-reduce:animate-none' : ''}`} />
                  <bdi className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{soundTitle(t, own, name)}</bdi>
                </button>
              );
            })}
          </div>
          {phone && Number(phone.sounds) < SOUND_SET && (
            <p className="mt-2 px-1 text-xs text-muted">{ts.more} <button type="button" onClick={askAppAgain} className="font-bold text-blue underline underline-offset-2">{ts.haveIt}</button></p>
          )}
          {(phone || kind === 'ring') && (
            <>
              <p className="mb-1.5 mt-3 px-1 text-xs font-bold text-muted">{ts.from}</p>
              <div className="grid grid-cols-2 gap-1.5">
                {phone ? (
                  <>
                    <button type="button" onClick={() => fromApp('tones')} className={FROM}><Smartphone size={18} aria-hidden className="shrink-0 text-blue" />{kind === 'ring' ? ts.tones : ts.tonesNotice}</button>
                    <button type="button" onClick={() => fromApp('file')} className={FROM}><FolderOpen size={18} aria-hidden className="shrink-0 text-blue" />{ts.file}</button>
                  </>
                ) : (
                  <label className={`${FROM} col-span-2`}>
                    <input
                      type="file"
                      accept="audio/*"
                      disabled={busy}
                      className="sr-only"
                      onChange={(e) => {
                        void fromFile(e.target.files?.[0]);
                        // The same file can be chosen again.
                        e.target.value = '';
                      }}
                    />
                    {busy ? <LoaderCircle size={18} aria-hidden className="shrink-0 animate-spin text-blue" /> : <FolderOpen size={18} aria-hidden className="shrink-0 text-blue" />}{ts.file}
                  </label>
                )}
              </div>
              {failed ? <p role="alert" className="mt-2 px-1 text-xs font-semibold text-error">{ts[failed]}</p> : kind === 'notice' && <p className="mt-2 px-1 text-xs text-muted">{ts.short}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
