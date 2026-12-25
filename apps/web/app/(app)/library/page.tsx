'use client';

import {
  BookOpen, Check, CircleHelp, Layers, NotebookPen, PencilLine, Play, Plus, RotateCcw, Search, Trash2, TriangleAlert, X,
} from '@/components/icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useI18n } from '@/components/i18n-provider';
import { EmptyState, ErrorNote, IconTile, LoadingBlock, LoadingLine, PageHeader, ProgressRing, Segmented, Star, StatRow, StatTile, cssVars, type Tone } from '@/components/ui';
import { celebrate } from '@/lib/celebrate';
import { useSynced } from '@/lib/changes';
import { useFound } from '@/lib/find';
import { latinDigits } from '@/lib/i18n/format';
import { currentUniversity } from '@/lib/me';
import {
  libraryApi,
  type AttemptResult, type Card, type Grade, type LibraryApi, type LibrarySummary, type Mistake, type Note,
  type NoteListItem, type Quiz, type QuizListItem, type QuizQuestion,
} from '@/lib/library';
import { realId } from '@/lib/pending-ids';
import { useList } from '@/lib/use-list';
import { plannerApi, type Course } from '@/lib/planner';

type Tab = 'review' | 'cards' | 'quizzes' | 'mistakes' | 'notes';
const TABS: { id: Tab; icon: typeof BookOpen }[] = [
  { id: 'review', icon: RotateCcw },
  { id: 'cards', icon: Layers },
  { id: 'quizzes', icon: CircleHelp },
  { id: 'mistakes', icon: TriangleAlert },
  { id: 'notes', icon: NotebookPen },
];

/** Shortens text for a question in a dialog. */
const short = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const calm = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function LibraryPage() {
  const { t } = useI18n();
  const tl = t.library;
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    currentUniversity().then(setUni);
  }, []);

  if (uni === undefined) return <><PageHeader icon={BookOpen} tone="indigo" title={t.nav.items.library.label} subtitle={tl.subtitle} /><LoadingBlock label={tl.loading} rows={4} /></>;
  if (uni === null) return <><PageHeader icon={BookOpen} tone="indigo" title={t.nav.items.library.label} subtitle={tl.subtitle} /><EmptyState title={tl.noUniTitle} body={tl.noUniBody} /></>;
  return <Library uni={uni} />;
}

/** What every tab needs: the API, the student's courses (for labels) and a way to report results. */
interface Ctx {
  uni: string;
  lib: LibraryApi;
  courses: Course[];
  courseName: (id: string | null) => string | undefined;
  run: <T>(fn: () => Promise<T>) => Promise<T | undefined>;
  busy: boolean;
  /** Set while leaving would lose work (a half-done quiz, an unsaved note): the question to ask first. */
  setGuard: (question: string | null) => void;
}

function Library({ uni }: { uni: string }) {
  const { t, plural, err } = useI18n();
  const tl = t.library;
  const lib = useMemo(() => libraryApi(uni, true), [uni]);
  const planner = useMemo(() => plannerApi(uni, true), [uni]);
  const [tab, setTab] = useState<Tab>('review');
  // Another screen can ask for a tab ("?tab=quizzes").
  useEffect(() => {
    const asked = TABS.find((x) => x.id === new URLSearchParams(window.location.search).get('tab'));
    if (!asked) return;
    setTab(asked.id);
    window.history.replaceState(null, '', '/library');
  }, []);
  const [summary, setSummary] = useState<LibrarySummary | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const guard = useRef<string | null>(null);
  const setGuard = useCallback((q: string | null) => {
    guard.current = q;
  }, []);

  useEffect(() => {
    lib.summary().then(setSummary).catch((e) => setError(err(e)));
  }, [lib, tick, err]);
  useEffect(() => {
    planner.courses().then(setCourses).catch(() => setCourses([]));
  }, [planner, tick]);
  useSynced(() => setTick((n) => n + 1));
  // Closing or reloading the page asks first while there is work to lose.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!guard.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, []);

  const run = useCallback(async <T,>(fn: () => Promise<T>) => {
    setBusy(true);
    setError(null);
    try {
      const out = await fn();
      setTick((n) => n + 1);
      return out;
    } catch (e) {
      setError(err(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [err]);
  const courseName = useCallback((id: string | null) => courses.find((c) => c.id === id)?.title, [courses]);
  const ctx: Ctx = { uni, lib, courses, courseName, run, busy, setGuard };

  const count: Partial<Record<Tab, number>> = summary
    ? { review: summary.cardsDue, cards: summary.cards, quizzes: summary.quizzes, mistakes: summary.openMistakes, notes: summary.notes }
    : {};
  const go = (next: Tab) => {
    if (next === tab) return;
    if (guard.current && !window.confirm(guard.current)) return;
    guard.current = null;
    setError(null);
    setTab(next);
  };
  // Something found with the search is in one of the tabs, which then shows it.
  useFound('library', true, (to) => {
    if (to.page !== 'library' || !to.tab) return false;
    go(to.tab);
  });

  return (
    <>
      <PageHeader icon={BookOpen} tone="indigo" title={t.nav.items.library.label} subtitle={tl.subtitle} />

      <StatRow>
        <StatTile icon={RotateCcw} tone="navy" label={t.dashboard.cardsDue} value={summary?.cardsDue ?? 0} hint={summary?.cardsDue ? t.dashboard.readyToReview : tl.noDueTitle} onClick={() => go('review')} pressed={tab === 'review'} />
        <StatTile icon={Layers} tone="violet" label={tl.tabs.cards} value={summary?.cards ?? 0} onClick={() => go('cards')} pressed={tab === 'cards'} />
        <StatTile icon={CircleHelp} tone="emerald" label={tl.tabs.quizzes} value={summary?.quizzes ?? 0} onClick={() => go('quizzes')} pressed={tab === 'quizzes'} />
        <StatTile icon={TriangleAlert} tone="blue" label={tl.tabs.mistakes} value={summary?.openMistakes ?? 0} hint={summary?.openMistakes ? plural(t.dashboard.mistakesToFix, summary.openMistakes) : undefined} warn={(summary?.openMistakes ?? 0) > 0} onClick={() => go('mistakes')} pressed={tab === 'mistakes'} />
      </StatRow>

      <div className="mb-6">
        <Segmented
          label={tl.sections}
          tabs
          value={tab}
          onChange={go}
          options={TABS.map((tb) => ({ id: tb.id, label: tl.tabs[tb.id], icon: tb.icon, count: count[tb.id], alert: tb.id === 'review' || tb.id === 'mistakes' }))}
        />
      </div>

      {error && <div className="mb-4"><ErrorNote text={error} /></div>}

      <div key={tab} role="tabpanel" aria-label={tl.tabs[tab]} className="fade-in">
        {tab === 'review' && <Review ctx={ctx} tick={tick} onAdd={() => go('cards')} />}
        {tab === 'cards' && <Cards ctx={ctx} tick={tick} />}
        {tab === 'quizzes' && <Quizzes ctx={ctx} tick={tick} />}
        {tab === 'mistakes' && <Mistakes ctx={ctx} tick={tick} />}
        {tab === 'notes' && <Notes ctx={ctx} tick={tick} />}
      </div>
    </>
  );
}

// ---- Review: flashcards due today -----------------------------------------------------------

const GRADES: { grade: Grade; cls: string }[] = [
  { grade: 'again', cls: 'border-error/30 bg-error/5 text-error hover:bg-error/10' },
  { grade: 'hard', cls: 'border-warning/30 bg-warning/5 text-warning hover:bg-warning/10' },
  { grade: 'good', cls: 'border-blue/30 bg-blue/5 text-blue hover:bg-blue/10' },
  { grade: 'easy', cls: 'border-success/30 bg-success/5 text-success hover:bg-success/10' },
];

/** Ready for the keyboard, without scrolling the screen down to it when the library opens. */
const focusInPlace = (el: HTMLButtonElement | null) => el?.focus({ preventScroll: true });

function Review({ ctx, tick, onAdd }: { ctx: Ctx; tick: number; onAdd: () => void }) {
  const { t, fill, plural, day, err } = useI18n();
  const tl = t.library;
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [last, setLast] = useState<Card | null>(null);
  const good = useRef<HTMLButtonElement>(null);
  const cheered = useRef(false);

  useEffect(() => {
    // Load once per visit; reviews then work through the queue without reloading it.
    if (queue === null && !failed) ctx.lib.cards(true).then(setQueue).catch((e) => setFailed(err(e)));
  }, [ctx.lib, queue, failed, tick, err]);

  const card = queue?.[0];
  const grade = async (g: Grade) => {
    if (!card || ctx.busy) return;
    const next = await ctx.run(() => ctx.lib.review(card.id, g));
    if (!next) return;
    setLast(next);
    setDone((d) => d + 1);
    setShown(false);
    setQueue((q) => (q ? q.slice(1) : q));
  };
  const gradeRef = useRef(grade);
  useEffect(() => {
    gradeRef.current = grade;
  });

  // Keys: Space turns the card over, then 1 to 4 answer.
  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target as HTMLElement | null;
      if (at?.closest('input, textarea, select, [contenteditable="true"]')) return;
      // Arabic and Kurdish keyboards may type ١–٤ on the same keys.
      const key = latinDigits(e.key);
      if (shown && ['1', '2', '3', '4'].includes(key)) {
        e.preventDefault();
        void gradeRef.current(GRADES[Number(key) - 1].grade);
      } else if (!shown && e.key === ' ' && !at?.closest('button, a')) {
        e.preventDefault();
        setShown(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, shown]);

  useEffect(() => {
    if (shown) good.current?.focus({ preventScroll: true });
  }, [shown]);

  useEffect(() => {
    if (queue && queue.length === 0 && done > 0 && !cheered.current) {
      cheered.current = true;
      celebrate(undefined, { count: 44, power: 1.15 });
    }
  }, [queue, done]);

  if (queue === null && failed) return <div className="mx-auto max-w-2xl"><ErrorNote text={failed} onRetry={() => setFailed(null)} /></div>;
  if (queue === null) return <div className="mx-auto max-w-2xl"><LoadingBlock label={tl.loadingCards} rows={3} /></div>;

  if (!card) {
    return done ? (
      <div className="card pop-in mx-auto max-w-2xl overflow-hidden text-center">
        <div className="brand-panel relative px-6 py-12">
          <Star className="sparkle absolute start-10 top-8 size-4 text-gold" style={cssVars({ '--t': '2.8s' })} />
          <Star className="sparkle absolute bottom-10 end-12 size-5 text-white/70" style={cssVars({ '--t': '3.4s', '--d': '-1.2s' })} />
          <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25">
            <svg viewBox="0 0 16 16" className="size-8" aria-hidden>
              <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="check-draw" />
            </svg>
          </span>
          <p className="mt-4 text-xl font-bold">{plural(tl.allDone, done)}</p>
          {last && <p className="mt-1 text-sm text-white/75">{fill(tl.lastBack, { date: day(last.dueDate) })}</p>}
        </div>
        <div className="p-4">
          <button onClick={onAdd} className="btn-ghost"><Plus size={18} aria-hidden /> {tl.addFlashcards}</button>
        </div>
      </div>
    ) : (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          title={tl.noDueTitle}
          body={last ? fill(tl.lastBack, { date: day(last.dueDate) }) : tl.noDueBody}
          action={<button onClick={onAdd} className="btn-primary"><Plus size={18} aria-hidden /> {tl.addFlashcards}</button>}
        />
      </div>
    );
  }

  const total = done + queue.length;
  const label = ctx.courseName(card.courseId) ?? tl.flashcard;
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-3 flex items-center gap-3 text-sm">
        <span className="font-semibold text-ink">{fill(tl.leftToday, { n: queue.length })}</span>
        {done > 0 && <span className="text-muted">· {fill(tl.doneN, { n: done })}</span>}
        <div className="ms-auto h-2 w-32 overflow-hidden rounded-full bg-bg-subtle ring-1 ring-line" role="progressbar" aria-label={tl.reviewedAria} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          <div className="h-full rounded-full bg-gradient-to-r from-[#a78bfa] to-[#6366f1] transition-[width] duration-500 rtl:bg-gradient-to-l" style={{ width: `${(done / total) * 100}%` }} />
        </div>
      </div>

      <div key={card.id} className="msg-in">
        <div className={`flip ${shown ? 'is-flipped' : ''}`}>
          <div className="flip-inner">
            <Face hidden={shown} label={label}>
              <p dir="auto" className="whitespace-pre-wrap text-xl font-semibold leading-snug text-ink sm:text-2xl">{card.front}</p>
            </Face>
            <Face back hidden={!shown} label={label}>
              <p dir="auto" className="whitespace-pre-wrap text-sm text-muted">{card.front}</p>
              <p dir="auto" className="mt-4 whitespace-pre-wrap text-lg font-medium leading-relaxed text-ink">{card.back}</p>
            </Face>
          </div>
        </div>
      </div>

      <div className="mt-4">
        {!shown ? (
          <button onClick={() => setShown(true)} className="btn-primary w-full py-3" ref={focusInPlace}>
            <RotateCcw size={19} aria-hidden /> {tl.showAnswer}
          </button>
        ) : (
          <div className="fade-in grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={tl.howWell}>
            {GRADES.map((b, i) => (
              <button
                key={b.grade}
                ref={b.grade === 'good' ? good : undefined}
                disabled={ctx.busy}
                onClick={() => grade(b.grade)}
                className={`rounded-xl border-2 px-3 py-2.5 text-start transition-all active:scale-95 disabled:opacity-60 ${b.cls}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{tl.grades[b.grade].label}</span>
                  <kbd aria-hidden className="hidden rounded-md border border-line bg-surface px-1.5 font-sans text-3xs font-semibold text-muted sm:inline">{i + 1}</kbd>
                </span>
                <span className="mt-0.5 block text-2xs leading-snug opacity-80">{tl.grades[b.grade].hint}</span>
              </button>
            ))}
          </div>
        )}
        <p className="mt-3 hidden text-center text-xs text-muted sm:block">{tl.keysTip}</p>
      </div>
    </div>
  );
}

/** One side of a flashcard. The side facing away is hidden from screen readers too. */
function Face({ back = false, hidden, label, children }: { back?: boolean; hidden: boolean; label: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div aria-hidden={hidden} className={`card relative flex min-h-64 flex-col overflow-hidden p-6 sm:p-8 ${back ? 'flip-back' : ''}`}>
      <span aria-hidden className={`absolute inset-x-0 top-0 h-1.5 ${back ? 'tone-emerald' : 'tone-violet'}`} />
      <span aria-hidden className={`pointer-events-none absolute -end-10 -top-10 size-40 rounded-full blur-2xl ${back ? 'bg-success/10' : 'bg-ai/10'}`} />
      <div className="relative mb-4 flex items-center justify-between gap-2">
        <span dir="auto" className="truncate text-xs font-semibold uppercase tracking-wide text-muted">{label}</span>
        <span className={`chip ${back ? 'bg-success/10 text-success' : 'bg-ai/10 text-ai'}`}>{back ? t.library.answer : t.library.question}</span>
      </div>
      <div className="relative flex flex-1 flex-col justify-center">{children}</div>
    </div>
  );
}

// ---- Flashcards -----------------------------------------------------------------------------

function Cards({ ctx, tick }: { ctx: Ctx; tick: number }) {
  const { t, fill, plural, day, parts } = useI18n();
  const tl = t.library;
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [labels, setLabels] = useState<{ courseId: string; topicId: string }>({ courseId: '', topicId: '' });
  const [bulk, setBulk] = useState('');
  const [mode, setMode] = useState<'one' | 'many'>('one');
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const { list: cards, failed, retry } = useList<Card>(() => ctx.lib.cards(), [ctx.lib, tick]);

  useFound('cards', true, (to) => { if (to.tab !== 'cards') return false; setQuery(''); });

  const l = { courseId: labels.courseId || null, topicId: labels.topicId || null };
  const q = query.trim().toLowerCase();
  const shown = (cards ?? []).filter((c) => !q || (c.front + ' ' + c.back).toLowerCase().includes(q));
  return (
    <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[22rem_1fr]">
      <Panel className="h-fit">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-2 pt-5">
          <div className="flex items-center gap-2.5">
            <IconTile icon={Plus} tone="violet" size="sm" />
            <h2 className="text-md font-bold text-ink">{tl.addFlashcards}</h2>
          </div>
          <Segmented size="sm" label={tl.howMany} value={mode} onChange={setMode} options={[{ id: 'one', label: tl.one }, { id: 'many', label: tl.many }]} />
        </div>
        <form
          className="space-y-3 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setNote(null);
            if (mode === 'one') {
              if (await ctx.run(() => ctx.lib.addCard({ front, back, ...l }))) { setFront(''); setBack(''); setNote(tl.cardAdded); }
            } else {
              const r = await ctx.run(() => ctx.lib.importCards({ text: bulk, ...l }));
              if (r) { setBulk(''); setNote(plural(tl.cardsAdded, r.added)); }
            }
          }}
        >
          {mode === 'one' ? (
            <>
              <textarea dir="auto" aria-label={tl.front} placeholder={tl.frontPlaceholder} value={front} onChange={(e) => setFront(e.target.value)} rows={2} className="input w-full" />
              <textarea dir="auto" aria-label={tl.back} placeholder={tl.backPlaceholder} value={back} onChange={(e) => setBack(e.target.value)} rows={3} className="input w-full" />
            </>
          ) : (
            <>
              <textarea dir="auto" aria-label={tl.bulkLabel} placeholder={tl.bulkPlaceholder} value={bulk} onChange={(e) => setBulk(e.target.value)} rows={7} className="input w-full font-mono text-xs" />
              <p className="text-xs text-muted">{tl.bulkHint}</p>
            </>
          )}
          <LabelPicker courses={ctx.courses} value={labels} onChange={setLabels} />
          <button disabled={ctx.busy || (mode === 'one' ? !front.trim() || !back.trim() : !bulk.trim())} className="btn-primary w-full">
            <Plus size={18} aria-hidden />{mode === 'one' ? tl.addCard : tl.addCards}
          </button>
          {note && <p className="fade-in flex items-center gap-1.5 text-xs font-medium text-success" role="status"><Check size={17} aria-hidden /> {note}</p>}
        </form>
      </Panel>

      <Panel>
        <div className="flex flex-wrap items-center gap-3 px-5 pb-2 pt-5">
          <h2 className="text-md font-bold text-ink">{tl.allCards}</h2>
          <span className="chip bg-bg-subtle text-muted">{cards?.length ?? 0}</span>
          {cards && cards.length > 5 && <SearchBox label={tl.searchCards} value={query} onChange={setQuery} className="w-full sm:ms-auto sm:w-56" />}
        </div>
        {cards === null && failed ? (
          <div className="p-4"><ErrorNote text={failed} onRetry={retry} /></div>
        ) : cards === null ? (
          <LoadingLine label={tl.loadingCards} className="p-5" />
        ) : shown.length === 0 ? (
          <EmptyState
            compact
            title={cards.length ? tl.noCardMatch : tl.noCardsTitle}
            body={cards.length ? tl.tryOtherWords : tl.noCardsBody}
          />
        ) : (
          <ul className="space-y-2 p-4">
            {shown.map((c, i) => (
              <li key={c.id} data-thing={`card-${c.id}`} className="list-row msg-in items-start" style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                <span aria-hidden className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-ai/10 text-ai"><Layers size={18} /></span>
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="text-sm font-semibold text-ink">{c.front}</p>
                  <p dir="auto" className="mt-0.5 text-sm text-muted">{c.back}</p>
                  <p className="mt-1 text-xs text-muted">
                    {parts([ctx.courseName(c.courseId), c.due ? tl.dueToday : fill(tl.nextOn, { date: day(c.dueDate) }), c.reps ? fill(tl.inARow, { n: c.reps }) : tl.new, c.lapses ? fill(tl.forgotten, { n: c.lapses }) : ''])}
                  </p>
                </div>
                {c.due && <span className="chip bg-gold-soft text-gold-ink">{tl.due}</span>}
                <button
                  aria-label={fill(tl.deleteCardAria, { front: c.front })}
                  onClick={() => window.confirm(fill(tl.deleteCardConfirm, { front: short(c.front) })) && ctx.run(() => ctx.lib.removeCard(c.id))}
                  className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"
                >
                  <Trash2 size={17} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

// ---- Quizzes --------------------------------------------------------------------------------

function Quizzes({ ctx, tick }: { ctx: Ctx; tick: number }) {
  const { t, fill, plural, parts } = useI18n();
  const tl = t.library;
  const [mode, setMode] = useState<{ kind: 'list' } | { kind: 'new' } | { kind: 'take'; quiz: Quiz }>({ kind: 'list' });

  const { list, failed, retry } = useList<QuizListItem>(() => ctx.lib.quizzes(), [ctx.lib, tick]);

  if (mode.kind === 'new') return <QuizBuilder ctx={ctx} onDone={() => setMode({ kind: 'list' })} />;
  if (mode.kind === 'take') return <TakeQuiz ctx={ctx} quiz={mode.quiz} onClose={() => setMode({ kind: 'list' })} />;

  const topicName = (id: string | null) => ctx.courses.flatMap((c) => c.topics).find((tp) => tp.id === id)?.title;
  const newQuiz = <button onClick={() => setMode({ kind: 'new' })} className="btn-primary"><Plus size={18} aria-hidden />{tl.newQuiz}</button>;
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-2 pt-5">
        <div className="flex items-center gap-2.5">
          <IconTile icon={CircleHelp} tone="blue" size="sm" />
          <h2 className="text-md font-bold text-ink">{tl.yourQuizzes}</h2>
        </div>
        {list && list.length > 0 && newQuiz}
      </div>
      {list === null && failed ? (
        <div className="p-4"><ErrorNote text={failed} onRetry={retry} /></div>
      ) : list === null ? (
        <LoadingLine label={tl.loadingQuizzes} className="p-5" />
      ) : list.length === 0 ? (
        <EmptyState compact title={tl.noQuizzesTitle} body={tl.noQuizzesBody} action={newQuiz} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
          {list.map((q, i) => {
            const pct = q.last && q.last.total ? Math.round((q.last.score / q.last.total) * 100) : null;
            const tone: Tone = pct === null ? 'slate' : pct >= 80 ? 'emerald' : pct >= 50 ? 'amber' : 'rose';
            return (
              <li key={q.id} data-thing={`quiz-${q.id}`} className="msg-in app-lift flex flex-col rounded-2xl border border-line bg-surface p-4 hover:border-blue/30 hover:shadow-md" style={{ animationDelay: `${i * 40}ms` }}>
                <div className="flex items-start gap-3">
                  <IconTile icon={CircleHelp} tone={tone} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-ink"><bdi>{q.title}</bdi></p>
                    <p className="mt-0.5 text-xs text-muted">
                      {parts([ctx.courseName(q.courseId), topicName(q.topicId), plural(tl.questions, q.questions)])}
                    </p>
                  </div>
                  <button
                    aria-label={fill(tl.deleteQuizAria, { title: q.title })}
                    onClick={() => window.confirm(fill(tl.deleteQuizConfirm, { title: short(q.title) })) && ctx.run(() => ctx.lib.removeQuiz(q.id))}
                    className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
                <div className="mt-4 flex items-end gap-3">
                  {q.last && pct !== null ? (
                    <div className="flex-1">
                      <div className="flex justify-between text-xs"><span className="text-muted">{tl.lastScore}</span><span className="font-semibold text-ink">{q.last.score}/{q.last.total}</span></div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-subtle">
                        <div className={`bar-reveal h-full rounded-full tone-${tone}`} style={{ width: `${Math.max(pct, 4)}%` }} />
                      </div>
                    </div>
                  ) : (
                    <span className="flex-1 text-xs text-muted">{tl.notTaken}</span>
                  )}
                  <button
                    disabled={ctx.busy}
                    onClick={async () => { const quiz = await ctx.run(() => ctx.lib.quiz(q.id)); if (quiz) setMode({ kind: 'take', quiz }); }}
                    className="btn-ghost"
                  >
                    <Play size={17} aria-hidden /> {q.last ? tl.retake : tl.take}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

const blankQuestion = (): QuizQuestion => ({ prompt: '', choices: ['', ''], answerIndex: 0, explanation: '' });

function QuizBuilder({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const { t, fill } = useI18n();
  const tl = t.library;
  const [title, setTitle] = useState('');
  const [labels, setLabels] = useState({ courseId: '', topicId: '' });
  const [qs, setQs] = useState<QuizQuestion[]>([blankQuestion()]);
  const set = (i: number, q: Partial<QuizQuestion>) => setQs((all) => all.map((x, j) => (j === i ? { ...x, ...q } : x)));
  const ready = title.trim() && qs.every((q) => q.prompt.trim() && q.choices.every((c) => c.trim()));
  const started = !!(title.trim() || qs.some((q) => q.prompt.trim() || q.choices.some((c) => c.trim())));

  useEffect(() => {
    ctx.setGuard(started ? tl.leaveQuiz : null);
    return () => ctx.setGuard(null);
  }, [started, ctx.setGuard, tl.leaveQuiz]); // eslint-disable-line react-hooks/exhaustive-deps

  const cancel = () => {
    if (started && !window.confirm(tl.leaveQuiz)) return;
    onDone();
  };

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await ctx.run(() =>
          ctx.lib.addQuiz({
            title: title.trim(),
            courseId: labels.courseId || null,
            topicId: labels.topicId || null,
            questions: qs.map((q) => ({ prompt: q.prompt.trim(), choices: q.choices.map((c) => c.trim()), answerIndex: q.answerIndex, explanation: q.explanation?.trim() || null })),
          }),
        );
        if (ok) {
          ctx.setGuard(null);
          onDone();
        }
      }}
    >
      <Panel>
        <div className="space-y-3 p-5">
          <div className="flex items-center gap-3">
            <IconTile icon={PencilLine} tone="blue" size="sm" />
            <h2 className="flex-1 font-semibold text-ink">{tl.newQuiz}</h2>
            <button type="button" onClick={cancel} aria-label={t.common.cancel} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><X size={21} /></button>
          </div>
          <input dir="auto" aria-label={tl.quizTitle} placeholder={tl.quizTitlePlaceholder} value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
          <LabelPicker courses={ctx.courses} value={labels} onChange={setLabels} />
          <p className="text-xs text-muted">{tl.masteryHint}</p>
        </div>
      </Panel>

      {qs.map((q, i) => (
        <Panel key={i} className="msg-in">
          <div className="space-y-2 p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted">
                <span className="tone-navy grid size-6 place-items-center rounded-lg text-2xs text-white">{i + 1}</span> {fill(tl.questionN, { n: i + 1 })}
              </span>
              {qs.length > 1 && (
                <button type="button" aria-label={fill(tl.removeQuestion, { n: i + 1 })} onClick={() => setQs((all) => all.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"><Trash2 size={17} /></button>
              )}
            </div>
            <textarea dir="auto" aria-label={fill(tl.questionN, { n: i + 1 })} placeholder={tl.questionPlaceholder} value={q.prompt} onChange={(e) => set(i, { prompt: e.target.value })} rows={2} className="input w-full" />
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-xs text-muted">{tl.choicesLegend}</legend>
              {q.choices.map((c, k) => (
                <div key={k} className="flex items-center gap-2">
                  <input type="radio" name={`answer-${i}`} aria-label={fill(tl.choiceRight, { n: k + 1 })} checked={q.answerIndex === k} onChange={() => set(i, { answerIndex: k })} className="size-4 shrink-0 accent-[var(--blue-fill)]" />
                  <input dir="auto" aria-label={fill(tl.choiceN, { n: k + 1 })} placeholder={fill(tl.choiceN, { n: k + 1 })} value={c} onChange={(e) => set(i, { choices: q.choices.map((x, j) => (j === k ? e.target.value : x)) })} className={`input flex-1 py-1 ${q.answerIndex === k ? 'border-success/50' : ''}`} />
                  {q.choices.length > 2 && (
                    <button type="button" aria-label={fill(tl.removeChoice, { n: k + 1 })} onClick={() => set(i, { choices: q.choices.filter((_, j) => j !== k), answerIndex: q.answerIndex === k ? 0 : q.answerIndex > k ? q.answerIndex - 1 : q.answerIndex })} className="rounded-lg p-1 text-muted transition-colors hover:text-error"><X size={17} /></button>
                  )}
                </div>
              ))}
              {q.choices.length < 8 && (
                <button type="button" onClick={() => set(i, { choices: [...q.choices, ''] })} className="tap-more text-xs font-medium text-blue hover:underline">{tl.addChoice}</button>
              )}
            </fieldset>
            <input dir="auto" aria-label={fill(tl.explanationAria, { n: i + 1 })} placeholder={tl.explanationPlaceholder} value={q.explanation ?? ''} onChange={(e) => set(i, { explanation: e.target.value })} className="input w-full" />
          </div>
        </Panel>
      ))}

      <div className="flex flex-wrap gap-2">
        {qs.length < 50 && <button type="button" onClick={() => setQs((all) => [...all, blankQuestion()])} className="btn-ghost"><Plus size={18} aria-hidden />{tl.addQuestion}</button>}
        <button disabled={ctx.busy || !ready} className="btn-primary"><Check size={18} aria-hidden /> {tl.saveQuiz}</button>
      </div>
    </form>
  );
}

function TakeQuiz({ ctx, quiz, onClose }: { ctx: Ctx; quiz: Quiz; onClose: () => void }) {
  const { t, fill, plural } = useI18n();
  const tl = t.library;
  const [answers, setAnswers] = useState<number[]>(() => quiz.questions.map(() => -1));
  const [result, setResult] = useState<AttemptResult | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const answered = answers.filter((a) => a >= 0).length;
  const inProgress = answered > 0 && !result;

  useEffect(() => {
    ctx.setGuard(inProgress ? tl.leaveTaking : null);
    return () => ctx.setGuard(null);
  }, [inProgress, ctx.setGuard, tl.leaveTaking]); // eslint-disable-line react-hooks/exhaustive-deps

  const check = async () => {
    const r = await ctx.run(() => ctx.lib.attempt(quiz.id, answers));
    if (!r) return;
    setResult(r);
    top.current?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    if (r.score === r.total) celebrate(undefined, { count: 48, power: 1.2 });
    else if (r.mastered) celebrate(undefined, { count: 24 });
  };
  const leave = () => {
    if (inProgress && !window.confirm(tl.leaveTaking)) return;
    ctx.setGuard(null);
    onClose();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div ref={top} className="flex scroll-mt-24 flex-wrap items-center gap-3">
        <IconTile icon={CircleHelp} tone="blue" size="sm" />
        <h2 dir="auto" className="min-w-0 flex-1 text-lg font-bold text-ink">{quiz.title}</h2>
        <button onClick={leave} className="btn-ghost">{tl.backToQuizzes}</button>
      </div>

      {result ? (
        <QuizResult result={result} onRetry={() => { setResult(null); setAnswers(quiz.questions.map(() => -1)); }} />
      ) : (
        <div className="flex items-center gap-3 text-xs text-muted">
          <span>{fill(tl.answeredOf, { n: answered, total: quiz.questions.length })}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-subtle ring-1 ring-line">
            <div className="tone-navy h-full rounded-full transition-[width] duration-300" style={{ width: `${(answered / Math.max(1, quiz.questions.length)) * 100}%` }} />
          </div>
        </div>
      )}

      {quiz.questions.map((q, i) => {
        const r = result?.results[i];
        return (
          <Panel key={q.id ?? i} className="msg-in" style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
            <div className="p-5">
              <fieldset>
                <legend className="mb-3 w-full">
                  <span className="flex items-start gap-3 font-semibold text-ink">
                    <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold ${r ? (r.correct ? 'bg-success-fill text-white' : 'bg-error-fill text-white') : answers[i] >= 0 ? 'tone-navy text-white' : 'bg-bg-subtle text-muted'}`}>
                      {r ? (r.correct ? <Check size={17} /> : <X size={17} />) : i + 1}
                    </span>
                    <span dir="auto" className="pt-0.5">{q.prompt}</span>
                    {r && <span className="sr-only">{r.correct ? tl.gotRight : tl.gotWrong}</span>}
                  </span>
                </legend>
                <div className="space-y-2">
                  {q.choices.map((c, k) => {
                    const picked = answers[i] === k;
                    const right = !!r && k === r.answerIndex;
                    const wrong = !!r && picked && !right;
                    const tone = right
                      ? 'border-success bg-success/10'
                      : wrong
                        ? 'shake border-error bg-error/10'
                        : r
                          ? 'border-line opacity-70'
                          : picked
                            ? 'border-blue bg-blue-pale shadow-[0_0_0_3px_rgb(37_99_235/0.12)]'
                            : 'border-line hover:border-blue/50 hover:bg-bg-subtle';
                    return (
                      <label key={k} className={`flex items-center gap-3 rounded-xl border-2 px-3 py-2.5 text-sm text-ink transition-all has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue/40 ${r ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]'} ${tone}`}>
                        <input type="radio" name={`q-${i}`} checked={picked} disabled={!!result} onChange={() => setAnswers((a) => a.map((x, j) => (j === i ? k : x)))} className="sr-only" />
                        <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-lg text-xs font-bold transition-colors ${right ? 'bg-success-fill text-white' : wrong ? 'bg-error-fill text-white' : picked ? 'tone-navy text-white' : 'bg-bg-subtle text-muted'}`}>
                          {right ? <Check size={16} /> : wrong ? <X size={16} /> : tl.letters[k] ?? String(k + 1)}
                        </span>
                        <span dir="auto" className="flex-1">{c}</span>
                        {right && <span className="sr-only">{tl.rightAnswer}</span>}
                        {wrong && <span className="sr-only">{tl.yourWrong}</span>}
                      </label>
                    );
                  })}
                </div>
                {r && !r.correct && r.explanation && (
                  <p className="fade-in mt-3 rounded-xl bg-bg-subtle px-3 py-2 text-sm text-muted"><b className="text-ink">{tl.why}</b><bdi>{r.explanation}</bdi></p>
                )}
              </fieldset>
            </div>
          </Panel>
        );
      })}

      {!result && (
        <button disabled={ctx.busy} onClick={check} className="btn-primary w-full py-3">
          <Check size={19} aria-hidden /> {answers.includes(-1) ? plural(tl.unanswered, answers.filter((a) => a < 0).length) : tl.checkAnswers}
        </button>
      )}
    </div>
  );
}

function QuizResult({ result, onRetry }: { result: AttemptResult; onRetry: () => void }) {
  const { t, fill, plural } = useI18n();
  const tl = t.library;
  const share = result.total ? result.score / result.total : 0;
  const pct = Math.round(share * 100);
  const strong = pct >= 80;
  const head = result.score === result.total ? tl.fullMarks : strong ? tl.greatWork : pct >= 50 ? tl.goodEffort : tl.keepGoing;
  const more = [
    result.mastered ? tl.masteredNote : '',
    result.newMistakes ? plural(tl.newMistakes, result.newMistakes) : '',
    result.putRight ? plural(tl.putRight, result.putRight) : '',
  ].filter(Boolean).join(' ') || tl.nothingNew;
  return (
    <div role="status" className="card pop-in flex flex-wrap items-center gap-5 p-5">
      <ProgressRing value={share} size={96} stroke={9} track="var(--bg-subtle)" from={strong ? '#4ade80' : '#93c5fd'} to={strong ? '#16a34a' : '#2563eb'} label={fill(tl.percentCorrect, { n: pct })}>
        <span className="text-lg font-bold text-ink">{result.score}/{result.total}</span>
      </ProgressRing>
      <div className="min-w-0 flex-1">
        <p className="text-lg font-bold text-ink">{fill(tl.youScored, { head, score: result.score, total: result.total })}</p>
        <p className="mt-1 text-sm text-muted">{more}</p>
        <button onClick={onRetry} className="btn-ghost mt-3"><RotateCcw size={17} aria-hidden /> {t.common.tryAgain}</button>
      </div>
    </div>
  );
}

// ---- Mistake notebook -----------------------------------------------------------------------

function Mistakes({ ctx, tick }: { ctx: Ctx; tick: number }) {
  const { t, fill, day, parts } = useI18n();
  const tl = t.library;
  const [resolved, setResolved] = useState(false);
  const [form, setForm] = useState({ question: '', wrongAnswer: '', rightAnswer: '', note: '' });
  const [labels, setLabels] = useState({ courseId: '', topicId: '' });

  useFound('mistakes', true, (to) => { if (to.tab !== 'mistakes') return false; if (to.resolved !== undefined) setResolved(to.resolved); });
  const { list, setList, failed, retry } = useList<Mistake>(() => ctx.lib.mistakes(resolved), [ctx.lib, resolved, tick]);

  return (
    <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[22rem_1fr]">
      <Panel className="h-fit">
        <form
          className="space-y-3 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await ctx.run(() =>
              ctx.lib.addMistake({ question: form.question, rightAnswer: form.rightAnswer, wrongAnswer: form.wrongAnswer || null, note: form.note || null, courseId: labels.courseId || null, topicId: labels.topicId || null }),
            );
            if (ok) setForm({ question: '', wrongAnswer: '', rightAnswer: '', note: '' });
          }}
        >
          <div className="flex items-center gap-2.5">
            <IconTile icon={TriangleAlert} tone="rose" size="sm" />
            <h2 className="text-md font-bold text-ink">{tl.logMistake}</h2>
          </div>
          <textarea dir="auto" aria-label={tl.mQuestion} placeholder={tl.mQuestionPlaceholder} value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} rows={2} className="input w-full" />
          <input dir="auto" aria-label={tl.yourAnswer} placeholder={tl.yourAnswerPlaceholder} value={form.wrongAnswer} onChange={(e) => setForm({ ...form, wrongAnswer: e.target.value })} className="input w-full" />
          <input dir="auto" aria-label={tl.rightAnswerLabel} placeholder={tl.rightAnswerPlaceholder} value={form.rightAnswer} onChange={(e) => setForm({ ...form, rightAnswer: e.target.value })} className="input w-full" />
          <input dir="auto" aria-label={tl.noteLabel} placeholder={tl.notePlaceholder} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className="input w-full" />
          <LabelPicker courses={ctx.courses} value={labels} onChange={setLabels} />
          <button disabled={ctx.busy || !form.question.trim() || !form.rightAnswer.trim()} className="btn-primary w-full"><Plus size={18} aria-hidden /> {tl.addToNotebook}</button>
          <p className="text-xs text-muted">{tl.autoAdded}</p>
        </form>
      </Panel>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-2 pt-5">
          <h2 className="text-md font-bold text-ink">{tl.notebook}</h2>
          <Segmented
            size="sm"
            label={tl.show}
            value={resolved ? 'right' : 'open'}
            onChange={(v) => { setList(null); setResolved(v === 'right'); }}
            options={[{ id: 'open', label: tl.open }, { id: 'right', label: tl.putRightTab }]}
          />
        </div>
        {list === null && failed ? (
          <div className="p-4"><ErrorNote text={failed} onRetry={retry} /></div>
        ) : list === null ? (
          <LoadingLine label={tl.loadingMistakes} className="p-5" />
        ) : list.length === 0 ? (
          <EmptyState
            compact
            title={resolved ? tl.nothingRightTitle : tl.noOpenTitle}
            body={resolved ? tl.nothingRightBody : tl.noOpenBody}
          />
        ) : (
          <ul className="space-y-2 p-4">
            {list.map((m, i) => (
              <li key={m.id} data-thing={`mistake-${m.id}`} className="list-row msg-in flex-wrap items-start py-3.5 sm:flex-nowrap" style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
                <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                  <p dir="auto" className="text-sm font-semibold text-ink">{m.question}</p>
                  <div className="mt-2 grid grid-cols-1 gap-1.5 text-sm">
                    {m.wrongAnswer && (
                      <p className="flex items-start gap-2 rounded-lg bg-error/5 px-2.5 py-1.5">
                        <X size={17} className="mt-0.5 shrink-0 text-error" aria-hidden />
                        <span className="min-w-0"><span className="text-muted">{tl.youSaid}</span><bdi className="text-ink">{m.wrongAnswer}</bdi></span>
                      </p>
                    )}
                    <p className="flex items-start gap-2 rounded-lg bg-success/5 px-2.5 py-1.5">
                      <Check size={17} className="mt-0.5 shrink-0 text-success" aria-hidden />
                      <span className="min-w-0"><span className="text-muted">{tl.right}</span><bdi className="font-medium text-ink">{m.rightAnswer}</bdi></span>
                    </p>
                  </div>
                  {m.note && <p dir="auto" className="mt-2 text-sm italic text-muted rtl:not-italic">{fill(tl.quoted, { text: m.note })}</p>}
                  <p className="mt-2 text-xs text-muted">{parts([ctx.courseName(m.courseId), m.source === 'quiz_question' ? tl.fromQuiz : tl.addedByYou, day(m.createdAt.slice(0, 10))])}</p>
                </div>
                <div className="flex w-full shrink-0 items-center justify-between gap-1 sm:w-auto">
                  <button
                    disabled={ctx.busy}
                    onClick={(e) => {
                      if (!m.resolved) celebrate(e.currentTarget, { count: 16, power: 0.7 });
                      void ctx.run(() => ctx.lib.updateMistake(m.id, { resolved: !m.resolved }));
                    }}
                    className={m.resolved ? 'btn-ghost' : 'btn-primary'}
                  >
                    {m.resolved ? <><RotateCcw size={17} aria-hidden /> {tl.reopen}</> : <><Check size={17} aria-hidden /> {tl.gotItNow}</>}
                  </button>
                  <button
                    aria-label={tl.deleteMistake}
                    onClick={() => window.confirm(tl.deleteMistakeConfirm) && ctx.run(() => ctx.lib.removeMistake(m.id))}
                    className="rounded-lg p-1.5 text-muted transition-colors hover:bg-error/10 hover:text-error"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

// ---- Notes ----------------------------------------------------------------------------------

function Notes({ ctx, tick }: { ctx: Ctx; tick: number }) {
  const { t, fill, date, day, parts } = useI18n();
  const tl = t.library;
  const [open, setOpen] = useState<Note | 'new' | null>(null);
  const [draft, setDraft] = useState({ title: '', body: '', courseId: '' });
  const [query, setQuery] = useState('');

  const { list, failed, retry } = useList<NoteListItem>(() => ctx.lib.notes(), [ctx.lib, tick]);

  const dirty = open === null
    ? false
    : open === 'new'
      ? !!(draft.title.trim() || draft.body.trim())
      : draft.title !== open.title || draft.body !== open.body || draft.courseId !== (open.courseId ?? '');

  useEffect(() => {
    ctx.setGuard(dirty ? tl.discard : null);
    return () => ctx.setGuard(null);
  }, [dirty, ctx.setGuard, tl.discard]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (n: Note | 'new') => {
    setOpen(n);
    setDraft(n === 'new' ? { title: '', body: '', courseId: '' } : { title: n.title, body: n.body, courseId: n.courseId ?? '' });
  };
  const mayLeave = () => !dirty || window.confirm(tl.discard);
  // A note found with the search.
  useFound('note', true, (to) => {
    if (to.tab !== 'notes' || !to.note) return false;
    if (open !== null && open !== 'new' && realId(open.id) === realId(to.note)) return;
    if (!mayLeave()) return;
    setQuery('');
    void ctx.run(() => ctx.lib.note(to.note!)).then((full) => full && edit(full));
  });
  /** A photo or recording needs a saved note to go on: a new one is saved first, with the time as its title when it has none. */
  const saveFirst = async () => {
    const title = draft.title.trim() || fill(tl.untitledNote, { date: date(new Date(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) });
    const saved = await ctx.run(() => ctx.lib.addNote({ title, body: draft.body, courseId: draft.courseId || null }));
    if (!saved) return null;
    edit(saved);
    return { noteId: saved.id };
  };
  const q = query.trim().toLowerCase();
  const shown = (list ?? []).filter((n) => !q || (n.title + ' ' + n.excerpt).toLowerCase().includes(q));

  return (
    <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[20rem_1fr]">
      <Panel className="h-fit">
        <div className="space-y-2 border-b border-line p-3">
          <button onClick={() => mayLeave() && edit('new')} className="btn-primary w-full"><Plus size={18} aria-hidden />{tl.newNote}</button>
          <SearchBox label={tl.searchNotes} value={query} onChange={setQuery} />
        </div>
        {list === null && failed ? (
          <div className="p-4"><ErrorNote text={failed} onRetry={retry} /></div>
        ) : list === null ? (
          <LoadingLine label={tl.loadingNotes} className="p-4" />
        ) : shown.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">{list.length ? tl.noNoteMatch : tl.noNotes}</p>
        ) : (
          <ul className="max-h-[34rem] space-y-1 overflow-y-auto p-2">
            {shown.map((n) => {
              const on = open !== null && open !== 'new' && realId(open.id) === realId(n.id);
              return (
                <li key={n.id}>
                  <button
                    aria-current={on ? 'true' : undefined}
                    onClick={async () => {
                      if (on || !mayLeave()) return;
                      const full = await ctx.run(() => ctx.lib.note(n.id));
                      if (full) edit(full);
                    }}
                    className={`relative w-full rounded-xl px-3 py-2.5 text-start transition-colors ${on ? 'bg-blue-pale' : 'hover:bg-bg-subtle'}`}
                  >
                    {on && <span aria-hidden className="tone-navy absolute inset-y-2 start-0 w-1 rounded-full" />}
                    <p dir="auto" className="truncate text-sm font-semibold text-ink">{n.title}</p>
                    <p dir="auto" className="mt-0.5 line-clamp-2 text-xs text-muted">{n.excerpt || tl.emptyNote}</p>
                    <p className="mt-1 text-2xs text-muted">{parts([ctx.courseName(n.courseId), day(n.updatedAt.slice(0, 10))])}</p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel>
        {open === null ? (
          <EmptyState
            compact
            title={tl.pickNoteTitle}
            body={tl.pickNoteBody}
            action={<button onClick={() => edit('new')} className="btn-primary"><Plus size={18} aria-hidden /> {tl.newNote}</button>}
          />
        ) : (
          <>
          <form
            key={open === 'new' ? 'new' : open.id}
            className="fade-in flex flex-col gap-3 p-5"
            onKeyDown={(e) => {
              // Ctrl+S (or Cmd+S) saves, as in other editors.
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                e.currentTarget.requestSubmit();
              }
            }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!draft.title.trim()) return;
              const body = { title: draft.title.trim(), body: draft.body, courseId: draft.courseId || null };
              const saved = await ctx.run(() => (open === 'new' ? ctx.lib.addNote(body) : ctx.lib.updateNote(open.id, body)));
              if (saved) edit(saved);
            }}
          >
            <input dir="auto" aria-label={tl.noteTitle} placeholder={tl.titlePlaceholder} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="input w-full text-base font-semibold" />
            <select aria-label={tl.course} value={draft.courseId} onChange={(e) => setDraft({ ...draft, courseId: e.target.value })} className="input w-full">
              <option value="">{tl.noCourse}</option>
              {ctx.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            <textarea aria-label={tl.noteBody} dir="auto" placeholder={tl.bodyPlaceholder} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={16} className="input min-h-72 w-full flex-1 leading-relaxed" />
            <div className="flex flex-wrap items-center gap-2">
              <button disabled={ctx.busy || !draft.title.trim()} className="btn-primary"><Check size={18} aria-hidden /> {t.common.save}</button>
              {open !== 'new' && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm(fill(tl.deleteNoteConfirm, { title: short(open.title) }))) return;
                    if (await ctx.run(() => ctx.lib.removeNote(open.id))) setOpen(null);
                  }}
                  className="btn-ghost text-error"
                >
                  <Trash2 size={17} aria-hidden /> {t.common.delete}
                </button>
              )}
              <span className="ms-auto text-xs text-muted" role="status">
                {dirty ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-gold-ink"><span aria-hidden className="pulse-dot size-1.5 rounded-full bg-gold" /> {tl.unsaved}</span>
                ) : open !== 'new' ? (
                  fill(tl.savedAt, { date: date(open.updatedAt, { dateStyle: 'medium', timeStyle: 'short' }) })
                ) : null}
              </span>
            </div>
          </form>
          <section aria-labelledby="note-files" className="border-t border-line">
            <h2 id="note-files" className="px-4 pt-4 text-sm font-semibold text-ink">{t.files.title}</h2>
            <Attachments uni={ctx.uni} place={open === 'new' ? null : { noteId: open.id }} ready={saveFirst} name={draft.title.trim() || tl.noteBody} />
          </section>
          </>
        )}
      </Panel>
    </div>
  );
}

// ---- Bits -----------------------------------------------------------------------------------

function Panel({ children, className = '', style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return <div className={`card overflow-hidden ${className}`} style={style}>{children}</div>;
}

function SearchBox({ label, value, onChange, className = '' }: { label: string; value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <Search size={18} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} className="input w-full ps-9" />
    </div>
  );
}

function LabelPicker({ courses, value, onChange }: { courses: Course[]; value: { courseId: string; topicId: string }; onChange: (v: { courseId: string; topicId: string }) => void }) {
  const { t } = useI18n();
  const tl = t.library;
  const topics = courses.find((c) => c.id === value.courseId)?.topics ?? [];
  if (!courses.length) return <p className="text-xs text-muted">{tl.addCoursesFirst}</p>;
  return (
    <div className="grid grid-cols-2 gap-2">
      <select aria-label={tl.course} value={value.courseId} onChange={(e) => onChange({ courseId: e.target.value, topicId: '' })} className="input min-w-0">
        <option value="">{tl.noCourse}</option>
        {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
      </select>
      <select aria-label={tl.topic} value={value.topicId} disabled={!topics.length} onChange={(e) => onChange({ ...value, topicId: e.target.value })} className="input min-w-0">
        <option value="">{tl.noTopic}</option>
        {topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.title}</option>)}
      </select>
    </div>
  );
}
