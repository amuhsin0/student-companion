'use client';

import { Check, Folder as FolderIcon, FolderInput, FolderOpen, FolderPlus, PencilLine, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { Folder } from '@/lib/courses';
import { useI18n } from './i18n-provider';

/**
 * A person's own folders on a course, as a row of tabs: All files, each folder with how much is in it, and New folder.
 * The open folder can be renamed or deleted (its files stay on the course).
 */
export function FolderBar({ folders, open, onOpen, onAdd, onRename, onRemove, busy }: {
  folders: Folder[];
  /** The open folder's id, or null for all files. */
  open: string | null;
  onOpen: (id: string | null) => void;
  onAdd: (name: string) => Promise<Folder | undefined>;
  onRename: (id: string, name: string) => Promise<unknown>;
  onRemove: (f: Folder) => Promise<unknown>;
  busy: boolean;
}) {
  const { t, fill } = useI18n();
  const ts = t.study;
  const [naming, setNaming] = useState<{ id: string | null; text: string } | null>(null);
  const current = folders.find((f) => f.id === open) ?? null;

  const tab = (on: boolean) =>
    `inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-all active:scale-95 ${on ? 'tone-navy text-white shadow-sm' : 'bg-bg-subtle text-ink ring-1 ring-line hover:ring-blue/40'}`;

  const save = async () => {
    if (!naming) return;
    const name = naming.text.trim();
    if (!name) return setNaming(null);
    if (naming.id) {
      await onRename(naming.id, name);
    } else {
      const made = await onAdd(name);
      if (made) onOpen(made.id);
    }
    setNaming(null);
  };

  return (
    <div className="space-y-3 p-4">
      <div role="tablist" aria-label={ts.folders} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <button type="button" role="tab" aria-selected={open === null} onClick={() => onOpen(null)} className={tab(open === null)}>
          {ts.allFiles}
        </button>
        {folders.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={open === f.id} onClick={() => onOpen(f.id)} className={tab(open === f.id)}>
            {open === f.id ? <FolderOpen size={15} aria-hidden /> : <FolderIcon size={15} aria-hidden />}
            <bdi className="max-w-40 truncate">{f.name}</bdi>
            <span className={`rounded-full px-1.5 text-2xs font-bold tabular-nums ${open === f.id ? 'bg-white/20' : 'bg-surface text-muted'}`}>{f.count}</span>
          </button>
        ))}
        {!naming && (
          <button type="button" disabled={busy} onClick={() => setNaming({ id: null, text: '' })} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-dashed border-line px-3 py-1.5 text-sm font-medium text-muted transition-colors hover:border-blue/40 hover:text-ink">
            <FolderPlus size={15} aria-hidden />{ts.newFolder}
          </button>
        )}
      </div>

      {naming && (
        <form className="fade-in flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input autoFocus dir="auto" aria-label={ts.folderName} placeholder={ts.folderName} maxLength={80} value={naming.text}
            onChange={(e) => setNaming({ ...naming, text: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null); } }}
            className="input min-w-0 flex-1" />
          <button disabled={busy || !naming.text.trim()} className="btn-primary"><Check size={15} aria-hidden />{t.common.save}</button>
          <button type="button" onClick={() => setNaming(null)} aria-label={t.common.cancel} className="btn-ghost px-2.5"><X size={15} aria-hidden /></button>
        </form>
      )}

      {current && !naming && (
        <p className="fade-in flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span className="min-w-0 flex-1">{fill(ts.inFolder, { name: current.name })}</span>
          <button type="button" onClick={() => setNaming({ id: current.id, text: current.name })} className="inline-flex items-center gap-1 font-medium text-blue hover:underline">
            <PencilLine size={12} aria-hidden />{fill(ts.renameFolder, { name: current.name })}
          </button>
          <button type="button" disabled={busy} onClick={() => confirm(fill(ts.deleteFolderConfirm, { name: current.name })) && void onRemove(current).then(() => onOpen(null))} className="inline-flex items-center gap-1 font-medium text-error hover:underline">
            <Trash2 size={12} aria-hidden />{fill(ts.deleteFolder, { name: current.name })}
          </button>
        </p>
      )}
    </div>
  );
}

/** A folder button on a file: opens the device's own list of the person's folders, to move the file into one or out of it. */
export function MoveToFolder({ folders, value, title, onMove, light = false }: {
  folders: Folder[];
  value: string | null;
  /** The file's title, for the label. */
  title: string;
  onMove: (folderId: string | null) => void;
  light?: boolean;
}) {
  const { t, fill } = useI18n();
  if (!folders.length) return null;
  const label = fill(t.study.moveToFolder, { title });
  return (
    <span title={label} className={`relative grid size-9 shrink-0 place-items-center rounded-xl transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue/40 ${light ? 'bg-white/10 text-white hover:bg-white/25' : value ? 'text-blue hover:bg-bg-subtle' : 'text-muted hover:bg-bg-subtle hover:text-ink'}`}>
      <FolderInput size={17} aria-hidden />
      <select aria-label={label} value={value ?? ''} onChange={(e) => onMove(e.target.value || null)} className="absolute inset-0 size-full cursor-pointer opacity-0">
        <option value="">{t.study.noFolder}</option>
        {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    </span>
  );
}
