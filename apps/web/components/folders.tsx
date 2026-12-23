'use client';

import { Check, Folder as FolderIcon, FolderInput, FolderPlus, PencilLine, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { COURSE_COLORS, folderColor, type CourseColor, type Folder } from '@/lib/courses';
import { useI18n } from './i18n-provider';
import { Menu, MenuItem, MenuSeparator, useMenuClose } from './menu';

/** What can change about a folder. */
export type FolderChange = { name?: string; color?: CourseColor };

/** A folder as a card shaped like one: its colour on the tab behind, how many files at the top, and its name. */
export function FolderCard({ f, label, onOpen }: { f: Folder; label: string; onOpen: () => void }) {
  const color = folderColor(f);
  return (
    <button type="button" onClick={onOpen} aria-label={label} title={f.name} className="group relative block w-full pt-3 text-start outline-none">
      <span aria-hidden className={`tone-${color} absolute end-0 top-0 h-8 w-[56%] rounded-t-[14px] [clip-path:polygon(16%_0,100%_0,100%_100%,0_100%)] rtl:[clip-path:polygon(0_0,84%_0,100%_100%,0_100%)]`} />
      <span className="relative flex aspect-square flex-col justify-between overflow-hidden rounded-[18px] bg-surface-solid p-3 shadow-[var(--shadow-sm)] ring-1 ring-line transition-[transform,box-shadow] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-md)] group-focus-visible:ring-2 group-focus-visible:ring-blue group-active:scale-[0.97] sm:aspect-[6/5]">
        <span aria-hidden className={`tone-${color} pointer-events-none absolute inset-0 opacity-[0.09]`} />
        <span aria-hidden className="relative text-xs font-bold tabular-nums text-muted">{f.count}</span>
        <bdi className="relative line-clamp-2 break-words text-sm font-bold leading-snug text-ink">{f.name}</bdi>
      </span>
    </button>
  );
}

/** A folder as one row of a list: its colour, its name and how many files are in it. Leaves room at the end for its ⋮ menu. */
export function FolderRow({ f, label, onOpen }: { f: Folder; label: string; onOpen: () => void }) {
  const { t, plural } = useI18n();
  return (
    <button type="button" onClick={onOpen} aria-label={label} title={f.name} className="flex w-full min-w-0 items-center gap-3 py-2.5 pe-12 ps-3 text-start outline-none transition-colors hover:bg-bg-subtle focus-visible:bg-bg-subtle">
      <span aria-hidden className={`tone-${folderColor(f)} grid size-11 shrink-0 place-items-center rounded-xl text-white shadow-sm`}><FolderIcon size={19} fill="currentColor" fillOpacity={0.28} /></span>
      <span className="min-w-0 flex-1">
        <bdi className="block truncate text-sm font-semibold text-ink">{f.name}</bdi>
        <span className="block text-xs tabular-nums text-muted">{plural(t.study.filesN, f.count)}</span>
      </span>
    </button>
  );
}

/** The dashed card or row that makes a new folder. */
export function NewFolderButton({ row = false, disabled, onClick }: { row?: boolean; disabled?: boolean; onClick: () => void }) {
  const { t } = useI18n();
  if (row) {
    return (
      <button type="button" disabled={disabled} onClick={onClick} className="flex w-full items-center gap-3 px-3 py-2.5 text-start text-sm font-semibold text-muted outline-none transition-colors hover:bg-bg-subtle hover:text-blue focus-visible:bg-bg-subtle focus-visible:text-blue">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl border-2 border-dashed border-line"><FolderPlus size={18} /></span>
        {t.study.newFolder}
      </button>
    );
  }
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="group block w-full pt-3 text-start outline-none">
      <span className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-[18px] border-2 border-dashed border-line px-2 text-center text-muted transition-colors group-hover:border-blue/50 group-hover:text-blue group-focus-visible:border-blue group-focus-visible:text-blue sm:aspect-[6/5]">
        <FolderPlus size={22} aria-hidden />
        <span className="text-xs font-semibold leading-tight">{t.study.newFolder}</span>
      </span>
    </button>
  );
}

/** A folder's ⋮ menu: rename it, give it another colour, or delete it (its files stay on the course). */
export function FolderMenu({ f, onRename, onColor, onDelete, className = '' }: { f: Folder; onRename: () => void; onColor: (c: CourseColor) => void; onDelete: () => void; className?: string }) {
  const { t, fill } = useI18n();
  const ts = t.study;
  return (
    <Menu label={fill(ts.folderMenu, { name: f.name })} className={className}>
      <MenuItem icon={PencilLine} onSelect={onRename}>{ts.rename}</MenuItem>
      <Colors value={folderColor(f)} onPick={onColor} />
      <MenuSeparator />
      <MenuItem icon={Trash2} danger onSelect={onDelete}>{t.common.delete}</MenuItem>
    </Menu>
  );
}

/** The box to type a new folder's name in, or a folder's new name. `onSave` resolves to nothing when that failed, and the box stays. */
export function FolderNameForm({ renaming, busy, onSave, onClose }: { renaming?: Folder; busy: boolean; onSave: (name: string) => Promise<unknown>; onClose: () => void }) {
  const { t, fill } = useI18n();
  const ts = t.study;
  const [text, setText] = useState(renaming?.name ?? '');
  const save = async () => {
    const name = text.trim();
    if (!name || name === renaming?.name) return onClose();
    if (await onSave(name)) onClose();
  };
  return (
    <form className="fade-in flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input
        autoFocus
        dir="auto"
        aria-label={renaming ? fill(ts.renameFolder, { name: renaming.name }) : ts.newFolder}
        placeholder={ts.folderName}
        maxLength={80}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
        className="input min-w-0 flex-1"
      />
      <button disabled={busy || !text.trim()} className="btn-primary"><Check size={15} aria-hidden />{t.common.save}</button>
      <button type="button" onClick={onClose} aria-label={t.common.cancel} className="btn-ghost px-2.5"><X size={15} aria-hidden /></button>
    </form>
  );
}

/** The colours a folder can have, in its ⋮ menu. */
function Colors({ value, onPick }: { value: CourseColor; onPick: (c: CourseColor) => void }) {
  const { t } = useI18n();
  const close = useMenuClose();
  return (
    <div role="group" aria-label={t.study.folderColor} className="px-3 pb-2 pt-1.5">
      <p aria-hidden className="mb-2 text-xs font-semibold text-muted">{t.study.folderColor}</p>
      <div className="grid grid-cols-8 gap-1.5">
        {COURSE_COLORS.map((c) => {
          const on = c === value;
          return (
            <button
              key={c}
              type="button"
              role="menuitemradio"
              aria-checked={on}
              aria-label={t.courses.colors[c]}
              title={t.courses.colors[c]}
              onClick={() => { close(); if (!on) onPick(c); }}
              className={`tone-${c} grid size-6 place-items-center rounded-full text-white outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-blue focus-visible:ring-offset-2 focus-visible:ring-offset-surface-solid ${on ? 'ring-2 ring-ink/60 ring-offset-2 ring-offset-surface-solid' : ''}`}
            >
              {on && <Check size={12} strokeWidth={3} aria-hidden />}
            </button>
          );
        })}
      </div>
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
