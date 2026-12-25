'use client';

import { BookOpen, Check, CheckCheck, ChevronDown, PencilLine, Plus, X } from '@/components/icons';
import { useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { useFound } from '@/lib/find';
import type { CourseDetail, CoursesApi, CourseTopic, TopicStatus } from '@/lib/courses';

type Run = <T>(fn: () => Promise<T>) => Promise<T | undefined>;

const NEXT: Record<TopicStatus, TopicStatus> = { new: 'studied', studied: 'mastered', mastered: 'new' };
const byPosition = (a: CourseTopic, b: CourseTopic) => a.position - b.position;

/** The topics a person studies: a lecture with topics in it counts as those topics. Progress and the planner count these. */
export function studyUnits(topics: CourseTopic[]) {
  const withParts = new Set(topics.map((t) => t.parentId).filter((x): x is string => !!x));
  return topics.filter((t) => !withParts.has(t.id));
}

/**
 * The course's topics, and lectures with topics inside them. Someone who studies the course ticks what they studied:
 * a topic, a topic in a lecture, or a whole lecture at once. Its lecturers (or, on their own course, the student) add,
 * remove and arrange them.
 */
export function Topics({ c, client, run, busy }: { c: CourseDetail; client: CoursesApi; run: Run; busy: boolean }) {
  const { t, fill } = useI18n();
  const ts = t.study;
  const co = t.courses;
  const [arranging, setArranging] = useState(false);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  // A topic found with the search: the lecture it is in opens.
  useFound('topics', true, (to) => {
    const lecture = to.course === c.id && c.topics.find((x) => `topic-${x.id}` === to.thing)?.parentId;
    if (!lecture) return false;
    setClosed((all) => new Set([...all].filter((x) => x !== lecture)));
  });
  const top = c.topics.filter((x) => !x.parentId).sort(byPosition);
  const partsOf = (id: string) => c.topics.filter((x) => x.parentId === id).sort(byPosition);
  const lectures = top.filter((x) => x.kind === 'lecture');
  const edit = c.canEdit && arranging;

  const remove = (x: CourseTopic) =>
    confirm(fill(x.kind === 'lecture' && partsOf(x.id).length ? ts.removeLectureConfirm : co.removeTopicConfirm, { title: x.title })) &&
    run(() => client.removeTopic(c.id, x.id));

  const row = (x: CourseTopic) => (
    <div className="flex min-h-11 items-center gap-2.5">
      {c.studying && <Tick x={x} onChange={(s) => run(() => client.setStatus(x.id, s))} busy={busy} />}
      <span dir="auto" className={`min-w-0 flex-1 text-sm ${x.status === 'mastered' ? 'text-muted' : 'text-ink'}`}>{x.title}</span>
      {c.studying && x.status && x.status !== 'new' && <span className={`chip shrink-0 ${x.status === 'mastered' ? 'bg-success/15 text-success' : 'bg-blue-pale text-blue'}`}>{ts.statusNames[x.status]}</span>}
      {edit && x.kind === 'topic' && lectures.length > 0 && (
        <select aria-label={fill(ts.moveToLecture, { title: x.title })} value={x.parentId ?? ''} disabled={busy}
          onChange={(e) => run(() => client.moveTopic(c.id, x.id, e.target.value || null))}
          className="input w-auto max-w-36 shrink-0 py-1 text-xs">
          <option value="">{ts.noLecture}</option>
          {lectures.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
        </select>
      )}
      {edit && <button type="button" aria-label={fill(co.removeTopicAria, { title: x.title })} onClick={() => void remove(x)} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-error/10 hover:text-error"><X size={17} aria-hidden /></button>}
    </div>
  );

  return (
    <>
      <ul className="space-y-1 p-3">
        {top.map((x) => {
          if (x.kind !== 'lecture') return <li key={x.id} data-thing={`topic-${x.id}`} className="rounded-xl px-2 hover:bg-bg-subtle/60">{row(x)}</li>;
          const parts = partsOf(x.id);
          const open = !closed.has(x.id);
          const done = parts.filter((p) => p.status && p.status !== 'new').length;
          return (
            <li key={x.id} className="rounded-2xl border border-line bg-bg-subtle/40">
              <div data-thing={`topic-${x.id}`} className="flex min-h-12 items-center gap-2.5 rounded-2xl px-2">
                {c.studying && <Tick x={x} onChange={(s) => run(() => client.setStatus(x.id, s))} busy={busy} />}
                <button type="button" aria-expanded={open} aria-label={fill(open ? ts.hideParts : ts.showParts, { title: x.title })} disabled={!parts.length && !c.canEdit}
                  onClick={() => setClosed((all) => { const next = new Set(all); if (next.has(x.id)) next.delete(x.id); else next.add(x.id); return next; })}
                  className="flex min-w-0 flex-1 items-center gap-2 py-2 text-start">
                  <BookOpen size={18} aria-hidden className="shrink-0 text-blue" />
                  <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{x.title}</span>
                  {c.studying && parts.length > 0 && <span className="shrink-0 text-2xs font-medium tabular-nums text-muted">{fill(ts.partsDone, { done, n: parts.length })}</span>}
                  {(parts.length > 0 || c.canEdit) && <ChevronDown size={19} aria-hidden className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />}
                </button>
                {edit && <button type="button" aria-label={fill(co.removeTopicAria, { title: x.title })} onClick={() => void remove(x)} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-error/10 hover:text-error"><X size={17} aria-hidden /></button>}
              </div>
              {open && (parts.length > 0 || c.canEdit) && (
                <ul className="ms-6 space-y-0.5 border-s border-line pb-2 ps-3 pe-2">
                  {parts.map((p) => <li key={p.id} data-thing={`topic-${p.id}`} className="rounded-xl">{row(p)}</li>)}
                  {c.canEdit && <li><AddInline label={fill(ts.addTopicTo, { title: x.title })} busy={busy} onAdd={(title) => run(() => client.addTopic(c.id, title, 'topic', x.id))} /></li>}
                </ul>
              )}
            </li>
          );
        })}
        {!c.topics.length && <li className="px-2 py-1 text-sm text-muted">{co.noTopics}</li>}
      </ul>
      {c.canEdit && (
        <div className="border-t border-line">
          <AddTopicOrLecture busy={busy} onAdd={(title, kind) => run(() => client.addTopic(c.id, title, kind))} />
          {c.topics.length > 1 && (
            <button type="button" onClick={() => setArranging(!arranging)} aria-pressed={arranging} className="tap-more mx-3 mb-3 inline-flex items-center gap-1 text-xs font-medium text-blue hover:underline">
              <PencilLine size={15} aria-hidden />{arranging ? ts.arrangeDone : ts.arrange}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** A round tick: empty when not studied yet, a check when studied, a double check when known well. A tap moves it on. */
function Tick({ x, onChange, busy }: { x: CourseTopic; onChange: (s: TopicStatus) => void; busy: boolean }) {
  const { t, fill } = useI18n();
  const s = x.status ?? 'new';
  const look = s === 'mastered' ? 'bg-success-fill text-white ring-success-fill' : s === 'studied' ? 'bg-blue-fill text-white ring-blue-fill' : 'bg-surface text-transparent ring-line hover:ring-blue/50 hover:text-blue/40';
  return (
    <button type="button" disabled={busy} onClick={() => onChange(NEXT[s])} aria-label={fill(t.study.tickAria, { title: x.title, status: t.study.statusNames[s] })}
      className={`grid size-7 shrink-0 place-items-center rounded-full ring-2 transition-all active:scale-90 disabled:opacity-70 ${look}`}>
      {s === 'mastered' ? <CheckCheck size={18} aria-hidden /> : <Check size={18} aria-hidden />}
    </button>
  );
}

function AddInline({ label, onAdd, busy }: { label: string; onAdd: (title: string) => Promise<unknown>; busy: boolean }) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  return (
    <form className="flex items-center gap-2 pt-1" onSubmit={async (e) => { e.preventDefault(); if (await onAdd(title.trim())) setTitle(''); }}>
      <input dir="auto" aria-label={label} placeholder={label} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} className="input min-w-0 flex-1 py-1.5 text-sm" />
      <button disabled={busy || !title.trim()} aria-label={t.common.add} className="btn-ghost px-2.5 py-1.5"><Plus size={18} aria-hidden /></button>
    </form>
  );
}

function AddTopicOrLecture({ onAdd, busy }: { onAdd: (title: string, kind: 'topic' | 'lecture') => Promise<unknown>; busy: boolean }) {
  const { t } = useI18n();
  const ts = t.study;
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'topic' | 'lecture'>('topic');
  return (
    <form className="space-y-2 p-3" onSubmit={async (e) => { e.preventDefault(); if (await onAdd(title.trim(), kind)) setTitle(''); }}>
      <div role="radiogroup" aria-label={t.courses.newTopic} className="inline-flex rounded-xl bg-bg-subtle p-0.5 ring-1 ring-line">
        {(['topic', 'lecture'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
            className={`rounded-[10px] px-3 py-1 text-xs font-semibold transition-colors ${kind === k ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>
            {k === 'topic' ? ts.topic : ts.lecture}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input dir="auto" aria-label={kind === 'topic' ? t.courses.newTopic : ts.addLecture} placeholder={kind === 'topic' ? t.setup.addTopic : ts.lecturePlaceholder} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} className="input min-w-0 flex-1" />
        <button disabled={busy || !title.trim()} className="btn-primary"><Plus size={18} aria-hidden />{t.common.add}</button>
      </div>
    </form>
  );
}
