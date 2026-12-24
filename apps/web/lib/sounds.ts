'use client';

// ZANORA's own sounds (made by scripts/make-sounds.mjs): ringtones for alarms and the focus timer, and notification sounds.
// Here they are played by the page: to try one out, and to ring while ZANORA is open. The Android app has the same ones inside
// it (android/native/Sounds.java) and plays them itself, with the phone locked too.
// A person can also pick a sound of their own from the device. The app keeps those itself (lib/alarm.ts); this keeps the ones
// picked in a browser.
import { useSyncExternalStore } from 'react';

export const RINGTONES = ['zanora', 'birds', 'rain', 'storm', 'stream', 'waves', 'night', 'fire', 'clock', 'knock', 'classic'] as const;
export const NOTICE_SOUNDS = ['zanora', 'page', 'pencil', 'keys', 'drop', 'bubbles', 'bird', 'breeze', 'stones', 'wood'] as const;
/** The number of the newest set of sounds. An app says which set it has inside it (Sounds.java), and those of a later one are not offered there. */
export const SOUND_SET = 2;
const IN_SET_2: readonly string[] = ['storm', 'stream', 'night', 'fire', 'clock', 'page', 'pencil', 'keys', 'breeze', 'stones'];
export const inSet = (name: string, set: number) => set >= 2 || !IN_SET_2.includes(name);
/** The one with the app's name, used until another is chosen. */
export const OWN_SOUND = 'zanora';
/** The phone's own sound, whatever it is. Only the Android app can play it. */
export const PHONE_SOUND = 'phone';
export type SoundKind = 'ring' | 'notice';
export type SoundName = (typeof RINGTONES)[number] | (typeof NOTICE_SOUNDS)[number] | typeof PHONE_SOUND | `own-${string}`;
/** A sound the person picked from this device. */
export interface OwnSound { id: `own-${string}`; title: string; kind: SoundKind }
export const isOwn = (name: unknown): name is OwnSound['id'] => typeof name === 'string' && /^own-[a-z0-9]{8}$/.test(name);

const LISTS: Record<SoundKind, readonly string[]> = { ring: RINGTONES, notice: NOTICE_SOUNDS };
/** A name this version knows: ZANORA's own sound for anything else. */
export const knownSound = (kind: SoundKind, name: unknown): SoundName =>
  name === PHONE_SOUND || isOwn(name) || LISTS[kind].includes(name as string) ? (name as SoundName) : OWN_SOUND;

let audio: AudioContext | null = null;
/** Browsers allow sound only from a tap, so the player is made ready at one. */
export function readySound() {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}

// ---- Picked in this browser --------------------------------------------------------------------------

const CACHE = 'zanora-sounds-v1';
const address = (id: string) => `/sounds/${id}`;
const BIGGEST = 30 * 1024 * 1024;
/** Of a whole song this much is kept, which rings again and again. */
const SECONDS = 60;

/** Keeps the beginning of an audio file on this device. Fails with "big", or with "bad" when it is not a sound the browser can play. */
export async function keepOwnSound(file: File): Promise<OwnSound> {
  if (file.size > BIGGEST) throw new Error('big');
  readySound();
  try {
    const sound = await audio!.decodeAudioData(await file.arrayBuffer());
    const id = `own-${crypto.randomUUID().slice(0, 8)}` as const;
    await (await caches.open(CACHE)).put(address(id), new Response(wav(sound), { headers: { 'content-type': 'audio/wav' } }));
    return { id, title: file.name.replace(/\.[A-Za-z0-9]{1,5}$/, '').trim().slice(0, 60), kind: 'ring' };
  } catch {
    throw new Error('bad');
  }
}

/** The first seconds as a WAV file in one channel, fading out at the end of a longer one. */
function wav(sound: AudioBuffer): ArrayBuffer {
  const length = Math.min(sound.length, SECONDS * sound.sampleRate);
  if (!length) throw new Error('silent');
  const fade = sound.length > length ? 2 * sound.sampleRate : 0;
  const channels = Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i));
  const out = new DataView(new ArrayBuffer(44 + length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + length * 2, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, sound.sampleRate, true);
  out.setUint32(28, sound.sampleRate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, length * 2, true);
  for (let i = 0; i < length; i++) {
    let v = 0;
    for (const c of channels) v += c[i]!;
    v /= channels.length;
    if (length - i < fade) v *= (length - i) / fade;
    out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true);
  }
  return out.buffer as ArrayBuffer;
}

export async function forgetOwnSound(id: OwnSound['id']) {
  kept.delete(id);
  try {
    await (await caches.open(CACHE)).delete(address(id));
  } catch {
    // Not kept here.
  }
}

// ---- Playing -----------------------------------------------------------------------------------------

const fileOf = (kind: SoundKind, name: SoundName) => (isOwn(name) ? name : `${kind}-${name === PHONE_SOUND ? OWN_SOUND : name}`);

/** Raised when a sound is made anew, so that no browser plays the one it kept. */
const MADE = 2;
const madeAt = (file: string) => `/sounds/${file}.mp3?v=${MADE}`;

const kept = new Map<string, Promise<AudioBuffer>>();
function load(file: string): Promise<AudioBuffer> {
  let sound = kept.get(file);
  if (!sound) {
    sound = (isOwn(file) ? caches.open(CACHE).then((c) => c.match(address(file))) : fetch(madeAt(file)))
      .then((r) => (r?.ok ? r.arrayBuffer() : Promise.reject(new Error(`sound ${file}: ${r?.status}`))))
      .then((bytes) => audio!.decodeAudioData(bytes));
    sound.catch(() => kept.delete(file));
    kept.set(file, sound);
  }
  return sound;
}
/** Fetches a ringtone before it is needed, so that it is there when it rings, without internet too (the service worker keeps it). */
export function keepRingtone(name: SoundName) {
  if (name !== PHONE_SOUND && !isOwn(name)) void fetch(madeAt(`ring-${name}`)).catch(() => {});
}

/** The file that is playing now, for the button that started it. */
let playing: string | null = null;
let stopNow: (() => void) | null = null;
/** Counts what was asked for, so that a sound still loading does not start after a newer one, or after silence. */
let turn = 0;
const listeners = new Set<() => void>();
const show = (file: string | null) => {
  playing = file;
  listeners.forEach((l) => l());
};
/** Whether a sound is playing. */
export const usePlaying = () => {
  const file = usePlayingFile();
  return (kind: SoundKind, name: SoundName) => file === fileOf(kind, name);
};
const usePlayingFile = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => playing, () => null);

/** Only trying one out, not an alarm that rings. */
let trying = false;

export function stopSound() {
  turn++;
  trying = false;
  stopNow?.();
  stopNow = null;
  if (playing) show(null);
}

/** Plays a sound: once, for so many seconds at most, or again and again until stopSound(). */
export async function playSound(kind: SoundKind, name: SoundName, { loop = false, most = 9 }: { loop?: boolean; most?: number } = {}) {
  stopSound();
  if (!audio) return;
  const mine = turn;
  const file = fileOf(kind, name);
  show(file);
  const sound = await load(file).catch(() => null);
  // Just made ready by a tap, the player needs a moment. Without a tap it never starts, so this does not wait for long.
  if (audio.state === 'suspended') await Promise.race([audio.resume().catch(() => {}), new Promise((done) => setTimeout(done, 500))]);
  if (mine !== turn) return;
  if (audio.state !== 'running') return show(null);
  if (!sound) {
    // Never kept, and no internet: plain beeps need no file.
    beep();
    if (!loop) return show(null);
    const again = setInterval(beep, 2000);
    stopNow = () => clearInterval(again);
    return;
  }
  const source = audio.createBufferSource();
  const volume = audio.createGain();
  source.buffer = sound;
  source.loop = loop;
  source.connect(volume).connect(audio.destination);
  source.onended = () => {
    if (mine === turn) stopSound();
  };
  source.start();
  if (!loop && sound.duration > most) {
    volume.gain.setValueAtTime(1, audio.currentTime + most - 0.8);
    volume.gain.linearRampToValueAtTime(0, audio.currentTime + most);
    source.stop(audio.currentTime + most);
  }
  stopNow = () => {
    // A short fade: cut off at once, a sound clicks.
    const now = audio!.currentTime;
    volume.gain.cancelScheduledValues(now);
    volume.gain.setTargetAtTime(0, now, 0.02);
    source.stop(now + 0.12);
  };
}

/** Lets the person hear a sound, at a tap. */
export function trySound(kind: SoundKind, name: SoundName) {
  readySound();
  void playSound(kind, name);
  trying = true;
}
export const stopTrying = () => {
  if (trying) stopSound();
};
export const isPlaying = () => playing !== null;

/** Three short beeps, all on one tone. */
function beep() {
  if (!audio || audio.state !== 'running') return;
  const from = audio.currentTime + 0.05;
  for (const at of [from, from + 0.2, from + 0.4]) {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = 'sine';
    tone.frequency.value = 1400;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.35, at + 0.01);
    volume.gain.setValueAtTime(0.35, at + 0.1);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.15);
  }
}
