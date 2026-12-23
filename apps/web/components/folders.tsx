'use client';

import { Check, ChevronRight, FolderInput, FolderOpen, FolderPlus, Folders as FoldersIcon, PencilLine, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { COURSE_COLORS, folderColor, type CourseColor, type Folder } from '@/lib/courses';
import { useI18n } from './i18n-provider';
import { Menu, MenuItem, MenuSeparator, useMenuClose } from './menu';
import { PanelHead } from './ui';

type Change = { name?: string; color?: CourseColor };

/**
 * A person's own folders on a course. With none open: a grid of folders, each in its colour with how many files are in it,
 * and New folder. With one open: the way back to all the folders, and the open folder's name. Each folder's ⋮ menu renames
 * it, gives it another colour or deletes it (its files stay on the course).
 */
export function CourseFolders({ folders, open, onOpen, onAdd, onUpdate, onRemove, busy }: {
  folders: Folder[];
  /** The open folder's id, or null for the folders themselves. */
  open: string | null;
  onOpen: (id: string | null) => void;
  /** Makes a folder. Resolves to nothing when it could not be made. */
  onAdd: (name: string) => Promise<unknown>;
  /** Renames a folder or gives it another colour. Resolves to nothing when that failed. */
  onUpdate: (f: Folder, change: Change) => Promise<unknown>;
  /** Deletes a folder. Resolves to nothing when it could not be deleted. */
  onRemove: (f: Folder) => Promise<unknown>;
  busy: boolean;
}) {
  const { t, fill, plural } = useI18n();
  const ts = t.study;
  // The name being typed: for a new folder (id null) or to rename one.
  const [naming, setNaming] = useState<{ id: string | null; text: string } | null>(null);
  const current = folders.find((f) => f.id === open) ?? null;
  const renaming = naming?.id ? folders.find((f) => f.id === naming.id) : undefined;

  const go = (id: string | null) => {
    setNaming(null);
    onOpen(id);
  };
  const save = async () => {
    if (!naming) return;
    const name = naming.text.trim();
    if (!name || name === renaming?.name) return setNaming(null);
    const done = renaming ? await onUpdate(renaming, { name }) : await onAdd(name);
    if (done) setNaming(null);
  };
  const remove = async (f: Folder) => {
    if (!confirm(fill(ts.deleteFolderConfirm, { name: f.name }))) return;
    if ((await onRemove(f)) && open === f.id) go(null);
  };

  const menu = (f: Folder, className = '') => (
    <Menu label={fill(ts.folderMenu, { name: f.name })} className={className}>
      <MenuItem icon={PencilLine} onSelect={() => setNaming({ id: f.id, text: f.name })}>{ts.rename}</MenuItem>
      <Colors value={folderColor(f)} onPick={(color) => void onUpdate(f, { color })} />
      <MenuSeparator />
      <MenuItem icon={Trash2} danger onSelect={() => void remove(f)}>{t.common.delete}</MenuItem>
    </Menu>
  );

  const form = naming && (
    <form className="fade-in flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input
        autoFocus
        dir="auto"
        aria-label={renaming ? fill(ts.renameFolder, { name: renaming.name }) : ts.newFolder}
        placeholder={ts.folderName}
        maxLength={80}
        value={naming.text}
        onChange={(e) => setNaming({ ...naming, text: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null); } }}
        className="input min-w-0 flex-1"
      />
      <button disabled={busy || !naming.text.trim()} className="btn-primary"><Check size={15} aria-hidden />{t.common.save}</button>
      <button type="button" onClick={() => setNaming(null)} aria-label={t.common.cancel} className="btn-ghost px-2.5"><X size={15} aria-hidden /></button>
    </form>
  );

  if (current) {
    // The open folder: its name large (whole, however long), then the way back to all the folders.
    return (
      <div className="p-4 sm:px-5">
        <div className="flex items-start gap-3">
          <span aria-hidden className={`tone-${folderColor(current)} mt-0.5 grid size-10 shrink-0 place-items-center rounded-2xl text-white shadow-sm`}><FolderOpen size={19} /></span>
          <h2 className="min-w-0 flex-1 break-words pt-2 text-lg font-bold leading-snug text-ink"><bdi>{current.name}</bdi></h2>
          {menu(current, 'shrink-0')}
        </div>
        <nav aria-label={ts.folders} className="mt-2 flex min-w-0 items-center gap-1 text-sm">
          <button type="button" onClick={() => go(null)} className="-ms-2 inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-blue transition-colors hover:bg-bg-subtle">
            <FoldersIcon size={15} aria-hidden />{ts.folders}
          </button>
          <ChevronRight size={14} aria-hidden className="shrink-0 text-muted rtl:-scale-x-100" />
          <bdi aria-current="page" className="min-w-0 truncate font-medium text-muted">{current.name}</bdi>
          <span aria-hidden className="shrink-0 text-muted">·</span>
          <span className="shrink-0 tabular-nums text-muted">{plural(ts.filesN, current.count)}</span>
        </nav>
        {form ? <div className="mt-3">{form}</div> : <p className="mt-1 text-xs text-muted">{ts.inFolder}</p>}
      </div>
    );
  }

  return (
    <>
      <PanelHead icon={FoldersIcon} title={ts.folders} hint={ts.foldersHint} className="px-5 pt-5" />
      <div className="space-y-4 p-4">
        {form}
        <ul className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6">
          {folders.map((f) => (
            <li key={f.id} className="relative">
              <FolderCard f={f} label={fill(ts.openFolder, { name: f.name, files: plural(ts.filesN, f.count) })} onOpen={() => go(f.id)} />
              {menu(f, 'absolute end-1 top-4')}
            </li>
          ))}
          <li>
            <button type="button" disabled={busy} onClick={() => setNaming({ id: null, text: '' })} className="group block w-full pt-3 text-start outline-none">
              <span className="flex aspect-square flex-col sm:aspect-[6/5] items-center justify-center gap-1.5 rounded-[18px] border-2 border-dashed border-line px-2 text-center text-muted transition-colors group-hover:border-blue/50 group-hover:text-blue group-focus-visible:border-blue group-focus-visible:text-blue">
                <FolderPlus size={22} aria-hidden />
                <span className="text-xs font-semibold leading-tight">{ts.newFolder}</span>
              </span>
            </button>
          </li>
        </ul>
      </div>
    </>
  );
}

/** A folder as a card shaped like one: its colour on the tab behind, how many files at the top, and its name. */
function FolderCard({ f, label, onOpen }: { f: Folder; label: string; onOpen: () => void }) {
  const color = folderColor(f);
  return (
    <button type="button" onClick={onOpen} aria-label={label} title={f.name} className="group relative block w-full pt-3 text-start outline-none">
      <span aria-hidden className={`tone-${color} absolute end-0 top-0 h-8 w-[56%] rounded-t-[14px] [clip-path:polygon(16%_0,100%_0,100%_100%,0_100%)] rtl:[clip-path:polygon(0_0,84%_0,100%_100%,0_100%)]`} />
      <span className="relative flex aspect-square flex-col sm:aspect-[6/5] justify-between overflow-hidden rounded-[18px] bg-surface-solid p-3 shadow-[var(--shadow-sm)] ring-1 ring-line transition-[transform,box-shadow] duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[var(--shadow-md)] group-focus-visible:ring-2 group-focus-visible:ring-blue group-active:scale-[0.97]">
        <span aria-hidden className={`tone-${color} pointer-events-none absolute inset-0 opacity-[0.09]`} />
        <span aria-hidden className="relative text-xs font-bold tabular-nums text-muted">{f.count}</span>
        <bdi className="relative line-clamp-2 break-words text-sm font-bold leading-snug text-ink">{f.name}</bdi>
      </span>
    </button>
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
