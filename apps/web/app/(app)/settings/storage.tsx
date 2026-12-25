'use client';

import { BookOpen, FileText, HardDrive, ImageIcon, Mic, type IconType } from '@/components/icons';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { PanelHead, Skeleton } from '@/components/ui';
import { useSynced } from '@/lib/changes';
import { filesApi, type StorageUse } from '@/lib/files';
import { fileSize } from '@/lib/tutor';

/** Each kind's own colour, light enough for its dark sign on it, and to stand out in the bar. */
const KINDS: { kind: 'photo' | 'audio' | 'pdf' | 'material'; icon: IconType; color: string }[] = [
  { kind: 'photo', icon: ImageIcon, color: '#ffc92e' },
  { kind: 'audio', icon: Mic, color: '#f9a8d4' },
  { kind: 'pdf', icon: FileText, color: '#7dd3fc' },
  { kind: 'material', icon: BookOpen, color: '#86efac' },
];

/** Settings › Your storage: one space for everything a person keeps, how much of it is used, and by what. */
export function StorageCard({ uni }: { uni: string }) {
  const { t, fill, plural } = useI18n();
  const ts = t.storage;
  const [use, setUse] = useState<StorageUse | null | undefined>(undefined);
  // Without an answer (never seen on this device, and offline now) there is nothing to show.
  const load = useCallback(() => filesApi(uni).storage().then(setUse, () => setUse((u) => u ?? null)), [uni]);
  useEffect(() => { void load(); }, [load]);
  useSynced(() => void load());
  if (use === null) return null;

  // A file still on its way to becoming course material counts as one.
  const of = (kind: string) => (use?.kinds ?? []).filter((k) => k.kind === kind || (kind === 'material' && k.kind === 'upload')).reduce((a, k) => ({ files: a.files + k.files, size: a.size + k.size }), { files: 0, size: 0 });
  const rows = KINDS.map((k) => ({ ...k, ...of(k.kind) }));

  return (
    <section className="card h-fit min-w-0 overflow-hidden" aria-label={ts.title}>
      <PanelHead thing="set-storage" icon={HardDrive} tone="blue" title={ts.title} hint={ts.about} className="px-5 pt-5" />
      <div className="px-5 pb-5 pt-4">
        {!use ? <Skeleton className="h-56 rounded-2xl" /> : (
          <>
            <div className="color-block tone-blue overflow-hidden p-4">
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
                <p className="text-sm font-bold"><span className="block text-4xl font-extrabold leading-none tabular-nums"><bdi>{use.used ? fileSize(use.used) : '0 MB'}</bdi></span><span className="mt-2 block">{fill(ts.of, { limit: fileSize(use.limit) })}</span></p>
                <p className="text-sm font-bold">{fill(ts.free, { size: fileSize(Math.max(0, use.limit - use.used)) })}</p>
              </div>
              <div aria-hidden className="mt-4 flex h-4 gap-0.5 overflow-hidden rounded-full bg-black/30 p-0.5">
                {rows.filter((r) => r.size > 0).map((r) => (
                  <span key={r.kind} className="space-in block h-full min-w-1.5 rounded-full" style={{ width: `${(r.size / use.limit) * 100}%`, background: r.color }} />
                ))}
              </div>
            </div>
            {use.used ? (
              <ul className="mt-3 divide-y divide-line">
                {rows.filter((r) => r.files > 0).map((r) => (
                  <li key={r.kind} className="flex items-center gap-3 py-2.5 text-sm">
                    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl text-[#1e1b4b]" style={{ background: r.color }}><r.icon size={20} /></span>
                    <span className="min-w-0 flex-1"><span className="block font-bold text-ink">{ts.kinds[r.kind]}</span><span className="block text-xs text-muted">{plural(t.study.filesN, r.files)}</span></span>
                    <span className="shrink-0 font-bold tabular-nums text-ink" dir="ltr">{fileSize(r.size)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-sm text-muted">{ts.none}</p>}
          </>
        )}
      </div>
    </section>
  );
}
