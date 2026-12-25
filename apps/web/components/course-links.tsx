'use client';

import { Check, Copy, ExternalLink, FileDown, FileText, Globe, LinkIcon, MessageCircle, MonitorPlay, PencilLine, Plus, Trash2, X, Youtube, type IconType } from '@/components/icons';
import { useEffect, useRef, useState } from 'react';
import { linkKind, siteOf, webAddress, type CourseLink, type CoursesApi } from '@/lib/courses';
import { realId } from '@/lib/pending-ids';
import { useI18n } from './i18n-provider';
import { Menu, MenuItem, MenuSeparator } from './menu';
import { ErrorNote, PanelHead, Skeleton, type Tone } from './ui';

/** The tile in front of a link, so a video, a download and a group chat are told apart before their names are read. */
const LOOK: Record<ReturnType<typeof linkKind>, { icon: IconType; tone: string }> = {
  youtube: { icon: Youtube, tone: 'red' },
  video: { icon: MonitorPlay, tone: 'pink' },
  download: { icon: FileDown, tone: 'emerald' },
  document: { icon: FileText, tone: 'orange' },
  chat: { icon: MessageCircle, tone: 'cyan' },
  site: { icon: Globe, tone: 'indigo' },
};
const TONE: Tone = 'violet';

/** The web pages a person keeps on a course (a video, a program to download), each under a name of their own. */
export function CourseLinks({ courseId, client, personal, busy, tick, run }: {
  courseId: string; client: CoursesApi;
  /** In their own space everything is theirs alone; elsewhere the box says who sees the links. */
  personal: boolean;
  busy: boolean;
  /** Goes up after every change: the links are read again. */
  tick: number;
  run: <T>(fn: () => Promise<T>) => Promise<T | undefined>;
}) {
  const { t } = useI18n();
  const co = t.courses;
  const [links, setLinks] = useState<CourseLink[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    let old = false;
    client.links(courseId).then((l) => { if (!old) { setLinks(l); setFailed(false); } }, () => { if (!old) setFailed(true); });
    return () => { old = true; };
  }, [client, courseId, tick, again]);

  return (
    <section className="card overflow-hidden">
      <PanelHead icon={LinkIcon} tone={TONE} title={co.linksTitle} hint={personal ? co.linksHint : co.linksHintOwn} className="px-5 pt-5" />
      <div className="mt-1 p-4">
        {!links && (failed ? <ErrorNote text={t.errors.generic} onRetry={() => { setFailed(false); setAgain((n) => n + 1); }} /> : <Skeleton className="h-16 rounded-2xl" />)}
        {links && !links.length && <p className="px-1 text-sm text-muted">{co.noLinks}</p>}
        {links && links.length > 0 && (
          <ul className="space-y-2">
            {links.map((l) => {
              // One added offline gets its real id when it reaches the server; what is being typed stays.
              const id = realId(l.id);
              return (
                <li key={id} data-thing={`link-${id}`}>
                  {editing === id
                    ? <LinkForm link={l} busy={busy} onSave={(b) => run(() => client.updateLink(id, b))} onClose={() => setEditing(null)} />
                    : <LinkRow l={l} onEdit={() => setEditing(id)} onDelete={() => run(() => client.removeLink(id))} />}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {links && <div className="border-t border-line p-3"><LinkForm busy={busy} onSave={(b) => run(() => client.addLink(courseId, b))} /></div>}
    </section>
  );
}

function LinkRow({ l, onEdit, onDelete }: { l: CourseLink; onEdit: () => void; onDelete: () => void }) {
  const { t, fill } = useI18n();
  const co = t.courses;
  const { icon: Icon, tone } = LOOK[linkKind(l.url)];
  // Under a link that is called after its site: the whole address.
  const site = siteOf(l.url);
  const under = site === l.name ? l.url.replace(/^https?:\/\/(www\.)?/i, '') : site;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className="list-row !gap-1 !p-0 !pe-1.5">
      <a href={l.url} target="_blank" rel="noopener noreferrer" className="group flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-2.5 ps-3 outline-none focus-visible:ring-2 focus-visible:ring-blue">
        <span aria-hidden className={`tone-${tone} on-tone grid size-11 shrink-0 place-items-center rounded-[14px] shadow-sm`}><Icon size={25} /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-sm font-bold leading-snug text-ink"><bdi>{l.name}</bdi></span>
          {copied
            ? <span role="status" className="fade-in flex items-center gap-1 text-xs font-semibold text-success"><Check size={14} aria-hidden />{co.linkCopied}</span>
            : <span className="flex items-center gap-1 text-xs text-muted group-hover:text-blue"><bdi dir="ltr" className="truncate">{under}</bdi><ExternalLink size={14} aria-hidden className="shrink-0 rtl:-scale-x-100" /></span>}
        </span>
      </a>
      <Menu label={fill(t.study.folderMenu, { name: l.name })}>
        <MenuItem icon={PencilLine} onSelect={onEdit}>{t.common.edit}</MenuItem>
        <MenuItem icon={Copy} onSelect={() => void navigator.clipboard?.writeText(l.url).then(() => setCopied(true), () => {})}>{co.linkCopy}</MenuItem>
        <MenuSeparator />
        <MenuItem icon={Trash2} danger onSelect={() => { if (confirm(fill(co.linkDeleteConfirm, { name: l.name }))) onDelete(); }}>{t.common.delete}</MenuItem>
      </Menu>
    </div>
  );
}

/** Adds a link, or changes one (then with a way out). Left without a name, a link is called after its site. */
function LinkForm({ link, busy, onSave, onClose }: { link?: CourseLink; busy: boolean; onSave: (b: { name: string; url: string }) => Promise<unknown>; onClose?: () => void }) {
  const { t } = useI18n();
  const co = t.courses;
  const [name, setName] = useState(link?.name ?? '');
  const [url, setUrl] = useState(link?.url ?? '');
  const [bad, setBad] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const help = `link-bad-${link?.id ?? 'new'}`;
  const save = async () => {
    const at = webAddress(url);
    if (!at) {
      setBad(true);
      box.current?.focus();
      return;
    }
    if (!(await onSave({ name: name.trim() || siteOf(at).slice(0, 80), url: at }))) return;
    if (onClose) return onClose();
    setName('');
    setUrl('');
  };
  return (
    <form
      noValidate
      className={`space-y-2 ${link ? 'fade-in rounded-2xl border border-line bg-bg-subtle p-3' : ''}`}
      onSubmit={(e) => { e.preventDefault(); void save(); }}
      onKeyDown={(e) => { if (e.key === 'Escape' && onClose) { e.stopPropagation(); onClose(); } }}
    >
      <input autoFocus={!!link} dir={name ? 'auto' : undefined} aria-label={co.linkName} placeholder={co.linkName} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="input w-full" />
      <div className="flex gap-2">
        {/* An address reads left to right in every language; the words asking for it follow the page. */}
        <input
          ref={box} dir={url ? 'ltr' : undefined} type="text" inputMode="url" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
          aria-label={co.linkUrl} placeholder={co.linkUrl} aria-invalid={bad || undefined} aria-describedby={bad ? help : undefined}
          value={url} maxLength={4000} onChange={(e) => { setUrl(e.target.value); setBad(false); }} className="input min-w-0 flex-1"
        />
        {!link && <button disabled={busy || !url.trim()} className="btn-primary"><Plus size={18} aria-hidden />{t.common.add}</button>}
      </div>
      {bad && <p id={help} role="alert" className="fade-in px-1 text-xs font-medium text-error">{co.linkBad}</p>}
      {link && (
        <div className="flex flex-wrap gap-2">
          <button disabled={busy || !url.trim()} className="btn-primary"><Check size={18} aria-hidden />{t.common.save}</button>
          <button type="button" onClick={onClose} className="btn-ghost"><X size={18} aria-hidden />{t.common.cancel}</button>
        </div>
      )}
    </form>
  );
}
