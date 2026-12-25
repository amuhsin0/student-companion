'use client';

// The signed-in person's own photo, or the first letter of their name: in the bar at the top, beside the menu and in Settings.
import { useCallback, useEffect, useState } from 'react';
import { api, apiResponse } from '@/lib/auth';
import { useSynced } from '@/lib/changes';
import { getMe } from '@/lib/me';
import { forgetFile, keepFile, keepKey, keptFile } from '@/lib/offline-store';
import { facePhoto } from '@/lib/photo';

interface Whose { id: string; photoAt?: string | null }
const CHANGED = 'zanora-face';
const nameOf = (u: Whose) => keepKey('cover', `me-${u.id}@${u.photoAt}`);
let shown: { name: string; url: string } | null = null;

/** The photo's address once it is here. From this device when it has it, so it also shows without the internet. */
async function faceUrl(u: Whose): Promise<string | null> {
  if (!u.photoAt) {
    shown = null;
    return null;
  }
  const name = nameOf(u);
  if (shown?.name === name) return shown.url;
  const kept = await keptFile(name);
  const photo: Blob = kept ?? (await apiResponse('/me/photo').then((r) => r.blob()));
  if (!kept) void keepFile(name, photo);
  shown = { name, url: URL.createObjectURL(photo) };
  return shown.url;
}

export function useMyFace(): string | null {
  const [url, setUrl] = useState<string | null>(() => shown?.url ?? null);
  const load = useCallback(() => { void getMe<{ user: Whose }>().then((m) => faceUrl(m.user)).then(setUrl).catch(() => {}); }, []);
  useEffect(() => {
    load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);
  useSynced(load);
  return url;
}

/** Sets their photo, or takes it away. */
export async function saveFace(file: File | null, was: Whose) {
  if (file) {
    const form = new FormData();
    const photo = await facePhoto(file);
    form.set('file', photo, 'me.jpg');
    const now = await api<Whose>('/me/photo', { method: 'PUT', body: form });
    await keepFile(nameOf(now), photo);
  } else await api('/me/photo', { method: 'DELETE' });
  if (was.photoAt) await forgetFile(nameOf(was)).catch(() => {});
  await getMe(true);
  window.dispatchEvent(new Event(CHANGED));
}

/** Give it a size, a shape and the size of its letter. */
export function MyFace({ name, className = '' }: { name: string; className?: string }) {
  const url = useMyFace();
  return (
    <span aria-hidden className={`relative grid shrink-0 place-items-center overflow-hidden font-bold text-white ${className}`}>
      {url ? <img src={url} alt="" className="absolute inset-0 size-full object-cover" /> : name.slice(0, 1).toUpperCase()}
    </span>
  );
}
