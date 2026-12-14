'use client';

import { BookOpen, Check, CircleHelp, Layers, NotebookPen, Plus, RotateCcw, Trash2, TriangleAlert, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/auth';
import {
  libraryApi,
  type AttemptResult, type Card, type Grade, type LibraryApi, type LibrarySummary, type Mistake, type Note,
  type NoteListItem, type Quiz, type QuizListItem, type QuizQuestion,
} from '@/lib/library';
import { dayLabel, messageOf, plannerApi, type Course } from '@/lib/planner';

type Tab = 'review' | 'cards' | 'quizzes' | 'mistakes' | 'notes';
const TABS: { id: Tab; label: string; icon: typeof BookOpen }[] = [
  { id: 'review', label: 'Review', icon: RotateCcw },
  { id: 'cards', label: 'Flashcards', icon: Layers },
  { id: 'quizzes', label: 'Quizzes', icon: CircleHelp },
  { id: 'mistakes', label: 'Mistakes', icon: TriangleAlert },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
];

export default function LibraryPage() {
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    api<{ memberships: { university: { id: string } }[] }>('/me')
      .then((me) => setUni(me.memberships[0]?.university.id ?? null))
      .catch(() => setUni(null));
  }, []);

  if (uni === undefined) return <p className="text-sm text-muted" role="status">Loading your library…</p>;
  if (uni === null) return <p className="text-sm text-muted">You are not a member of a university yet, so there is no library to show.</p>;
  return <Library uni={uni} />;
}

/** What every tab needs: the API, the student's courses (for labels) and a way to report results. */
interface Ctx {
  lib: LibraryApi;
  courses: Course[];
  courseName: (id: string | null) => string | undefined;
  run: <T>(fn: () => Promise<T>) => Promise<T | undefined>;
  busy: boolean;
}

function Library({ uni }: { uni: string }) {
  const lib = useMemo(() => libraryApi(uni), [uni]);
  const planner = useMemo(() => plannerApi(uni), [uni]);
  const [tab, setTab] = useState<Tab>('review');
  const [summary, setSummary] = useState<LibrarySummary | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    lib.summary().then(setSummary).catch((e) => setError(messageOf(e)));
  }, [lib, tick]);
  useEffect(() => {
    planner.courses().then(setCourses).catch(() => setCourses([]));
  }, [planner]);

  const run = useCallback(async <T,>(fn: () => Promise<T>) => {
    setBusy(true);
    setError(null);
    try {
      const out = await fn();
      setTick((t) => t + 1);
      return out;
    } catch (e) {
      setError(messageOf(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  const courseName = useCallback((id: string | null) => courses.find((c) => c.id === id)?.title, [courses]);
  const ctx: Ctx = { lib, courses, courseName, run, busy };

  const count: Partial<Record<Tab, number>> = summary
    ? { review: summary.cardsDue, cards: summary.cards, quizzes: summary.quizzes, mistakes: summary.openMistakes, notes: summary.notes }
    : {};

  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-ink">Study Library</h1>
        <p className="mt-1 text-sm text-muted">
          Your notes, flashcards, quizzes and mistakes. Cards due and open mistakes become review sessions in My Planner.
        </p>
      </div>

      <div role="tablist" aria-label="Library sections" className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm ${tab === t.id ? 'border-blue bg-blue text-white' : 'border-line bg-surface text-ink hover:border-blue'}`}
          >
            <t.icon size={15} aria-hidden />
            {t.label}
            {count[t.id] ? (
              <span className={`rounded-full px-1.5 text-xs ${tab === t.id ? 'bg-white/25' : t.id === 'review' || t.id === 'mistakes' ? 'bg-warning/15 text-warning' : 'bg-bg-subtle text-muted'}`}>
                {count[t.id]}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {error && (
        <p className="mb-4 flex items-center gap-2 rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-sm text-ink" role="alert">
          <Undo2 size={15} className="text-error" aria-hidden /> {error}
        </p>
      )}

      {tab === 'review' && <Review ctx={ctx} tick={tick} onAdd={() => setTab('cards')} />}
      {tab === 'cards' && <Cards ctx={ctx} tick={tick} />}
      {tab === 'quizzes' && <Quizzes ctx={ctx} tick={tick} />}
      {tab === 'mistakes' && <Mistakes ctx={ctx} tick={tick} />}
      {tab === 'notes' && <Notes ctx={ctx} tick={tick} />}
    </>
  );
}

// ---- Review: flashcards due today -----------------------------------------------------------

const GRADE_BUTTONS: { grade: Grade; label: string; hint: string; cls: string }[] = [
  { grade: 'again', label: 'Again', hint: 'Forgot: see it tomorrow', cls: 'border-error/40 text-error hover:bg-error/10' },
  { grade: 'hard', label: 'Hard', hint: 'Remembered with effort', cls: 'border-warning/40 text-warning hover:bg-warning/10' },
  { grade: 'good', label: 'Good', hint: 'Remembered', cls: 'border-blue/40 text-blue hover:bg-blue-pale' },
  { grade: 'easy', label: 'Easy', hint: 'Knew it at once', cls: 'border-success/40 text-success hover:bg-success/10' },
];

function Review({ ctx, tick, onAdd }: { ctx: Ctx; tick: number; onAdd: () => void }) {
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [last, setLast] = useState<Card | null>(null);

  useEffect(() => {
    // Load once per visit; reviews then work through the queue without reloading it.
    if (queue === null) ctx.lib.cards(true).then(setQueue).catch(() => setQueue([]));
  }, [ctx.lib, queue, tick]);

  if (queue === null) return <p className="text-sm text-muted" role="status">Loading cards…</p>;
  const card = queue[0];

  if (!card) {
    return (
      <Panel>
        <div className="px-6 py-12 text-center">
          <Check size={28} className="mx-auto mb-3 text-success" aria-hidden />
          <p className="font-medium text-ink">{done ? `All done: ${done} card${done > 1 ? 's' : ''} reviewed.` : 'No cards due today.'}</p>
          <p className="mt-1 text-sm text-muted">{last ? `The last one comes back on ${dayLabel(last.dueDate)}.` : 'Add cards and they are due the same day.'}</p>
          <button onClick={onAdd} className="btn-ghost mx-auto mt-4 inline-flex">Add flashcards</button>
        </div>
      </Panel>
    );
  }

  const grade = async (g: Grade) => {
    const next = await ctx.run(() => ctx.lib.review(card.id, g));
    if (!next) return;
    setLast(next);
    setDone((d) => d + 1);
    setShown(false);
    setQueue((q) => (q ? q.slice(1) : q));
  };

  return (
    <div className="mx-auto max-w-2xl">
      <p className="mb-3 text-sm text-muted">{queue.length} left today{done ? ` · ${done} done` : ''}</p>
      <Panel>
        <div className="px-6 py-8">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">{ctx.courseName(card.courseId) ?? 'Flashcard'}</p>
          <p dir="auto" className="whitespace-pre-wrap text-lg font-medium text-ink">{card.front}</p>
          {shown && <p dir="auto" className="mt-6 whitespace-pre-wrap border-t border-line pt-6 text-ink">{card.back}</p>}
        </div>
        <div className="border-t border-line px-6 py-4">
          {!shown ? (
            <button onClick={() => setShown(true)} className="btn-primary w-full" autoFocus>Show answer</button>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {GRADE_BUTTONS.map((b) => (
                <button key={b.grade} disabled={ctx.busy} onClick={() => grade(b.grade)} title={b.hint} className={`rounded-lg border bg-surface px-3 py-2 text-sm font-medium ${b.cls}`}>
                  {b.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

// ---- Flashcards -----------------------------------------------------------------------------

function Cards({ ctx, tick }: { ctx: Ctx; tick: number }) {
  const [cards, setCards] = useState<Card[]>([]);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [labels, setLabels] = useState<{ courseId: string; topicId: string }>({ courseId: '', topicId: '' });
  const [bulk, setBulk] = useState('');
  const [mode, setMode] = useState<'one' | 'many'>('one');
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    ctx.lib.cards().then(setCards).catch(() => setCards([]));
  }, [ctx.lib, tick]);

  const l = { courseId: labels.courseId || null, topicId: labels.topicId || null };
  return (
    <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[22rem_1fr]">
      <Panel>
        <div className="flex border-b border-line text-sm">
          {(['one', 'many'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className={`flex-1 px-4 py-2.5 ${mode === m ? 'border-b-2 border-blue font-medium text-blue' : 'text-muted'}`}>
              {m === 'one' ? 'One card' : 'Many at once'}
            </button>
          ))}
        </div>
        <form
          className="space-y-3 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (mode === 'one') {
              if (await ctx.run(() => ctx.lib.addCard({ front, back, ...l }))) { setFront(''); setBack(''); setNote('Card added. It is due today.'); }
            } else {
              const r = await ctx.run(() => ctx.lib.importCards({ text: bulk, ...l }));
              if (r) { setBulk(''); setNote(`${r.added} card${r.added > 1 ? 's' : ''} added.`); }
            }
          }}
        >
          {mode === 'one' ? (
            <>
              <textarea aria-label="Front" placeholder="Front: a question or term" value={front} onChange={(e) => setFront(e.target.value)} rows={2} className="input w-full" />
              <textarea aria-label="Back" placeholder="Back: the answer" value={back} onChange={(e) => setBack(e.target.value)} rows={3} className="input w-full" />
            </>
          ) : (
            <>
              <textarea aria-label="Cards, one per line" placeholder={'One card per line:\nOhm’s law :: V = I·R\nNyquist rate :: twice the highest frequency'} value={bulk} onChange={(e) => setBulk(e.target.value)} rows={7} className="input w-full font-mono text-xs" />
              <p className="text-xs text-muted">Write front :: back on each line, or paste two columns from a spreadsheet.</p>
            </>
          )}
          <LabelPicker courses={ctx.courses} value={labels} onChange={setLabels} />
          <button disabled={ctx.busy || (mode === 'one' ? !front.trim() || !back.trim() : !bulk.trim())} className="btn-primary w-full">
            <Plus size={15} aria-hidden />{mode === 'one' ? 'Add card' : 'Add cards'}
          </button>
          {note && <p className="text-xs text-success" role="status">{note}</p>}
        </form>
      </Panel>

      <Panel>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="font-semibold text-ink">All cards</h2>
          <span className="text-sm text-muted">{cards.length}</span>
        </div>
        {cards.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted">No flashcards yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {cards.map((c) => (
              <li key={c.id} className="flex items-start gap-4 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="text-sm font-medium text-ink">{c.front}</p>
                  <p dir="auto" className="mt-0.5 text-sm text-muted">{c.back}</p>
                  <p className="mt-1 text-xs text-muted">
                    {[ctx.courseName(c.courseId), c.due ? 'Due today' : `Next ${dayLabel(c.dueDate)}`, c.reps ? `${c.reps} in a row` : 'New', c.lapses ? `forgotten ${c.lapses}×` : ''].filter(Boolean).join(' · ')}
                  </p>
                </div>
                {c.due && <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs text-warning">Due</span>}
                <button aria-label={`Delete card "${c.front}"`} onClick={() => ctx.run(() => ctx.lib.removeCard(c.id))} className="text-muted hover:text-error">
                  <Trash2 size={14} />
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
  const [list, setList] = useState<QuizListItem[]>([]);
  const [mode, setMode] = useState<{ kind: 'list' } | { kind: 'new' } | { kind: 'take'; quiz: Quiz }>({ kind: 'list' });

  useEffect(() => {
    ctx.lib.quizzes().then(setList).catch(() => setList([]));
  }, [ctx.lib, tick]);

  if (mode.kind === 'new') return <QuizBuilder ctx={ctx} onDone={() => setMode({ kind: 'list' })} />;
  if (mode.kind === 'take') return <TakeQuiz ctx={ctx} quiz={mode.quiz} onClose={() => setMode({ kind: 'list' })} />;

  const topicName = (id: string | null) => ctx.courses.flatMap((c) => c.topics).find((t) => t.id === id)?.title;
  return (
    <Panel>
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="font-semibold text-ink">Your quizzes</h2>
        <button onClick={() => setMode({ kind: 'new' })} className="btn-primary"><Plus size={15} aria-hidden />New quiz</button>
      </div>
      {list.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted">No quizzes yet. Write one to test yourself; wrong answers go to your mistake notebook.</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((q) => (
            <li key={q.id} className="flex items-center gap-4 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{q.title}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {[ctx.courseName(q.courseId), topicName(q.topicId), `${q.questions} question${q.questions > 1 ? 's' : ''}`, q.last ? `last score ${q.last.score}/${q.last.total}` : 'not taken yet'].filter(Boolean).join(' · ')}
                </p>
              </div>
              <button disabled={ctx.busy} onClick={async () => { const quiz = await ctx.run(() => ctx.lib.quiz(q.id)); if (quiz) setMode({ kind: 'take', quiz }); }} className="btn-ghost">
                Take
              </button>
              <button aria-label={`Delete quiz "${q.title}"`} onClick={() => ctx.run(() => ctx.lib.removeQuiz(q.id))} className="text-muted hover:text-error">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const blankQuestion = (): QuizQuestion => ({ prompt: '', choices: ['', ''], answerIndex: 0, explanation: '' });

function QuizBuilder({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [labels, setLabels] = useState({ courseId: '', topicId: '' });
  const [qs, setQs] = useState<QuizQuestion[]>([blankQuestion()]);
  const set = (i: number, q: Partial<QuizQuestion>) => setQs((all) => all.map((x, j) => (j === i ? { ...x, ...q } : x)));
  const ready = title.trim() && qs.every((q) => q.prompt.trim() && q.choices.every((c) => c.trim()));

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
        if (ok) onDone();
      }}
    >
      <Panel>
        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-ink">New quiz</h2>
            <button type="button" onClick={onDone} aria-label="Cancel" className="text-muted hover:text-ink"><X size={18} /></button>
          </div>
          <input aria-label="Quiz title" placeholder="Title, e.g. Fourier series check" value={title} onChange={(e) => setTitle(e.target.value)} className="input w-full" />
          <LabelPicker courses={ctx.courses} value={labels} onChange={setLabels} />
          <p className="text-xs text-muted">Pick a topic and a score of 80% or more marks it mastered in My Planner.</p>
        </div>
      </Panel>

      {qs.map((q, i) => (
        <Panel key={i}>
          <div className="space-y-2 p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wide text-muted">Question {i + 1}</span>
              {qs.length > 1 && (
                <button type="button" aria-label={`Remove question ${i + 1}`} onClick={() => setQs((all) => all.filter((_, j) => j !== i))} className="text-muted hover:text-error"><Trash2 size={14} /></button>
              )}
            </div>
            <textarea aria-label={`Question ${i + 1}`} placeholder="The question" value={q.prompt} onChange={(e) => set(i, { prompt: e.target.value })} rows={2} className="input w-full" />
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-xs text-muted">Choices: tick the right one</legend>
              {q.choices.map((c, k) => (
                <div key={k} className="flex items-center gap-2">
                  <input type="radio" name={`answer-${i}`} aria-label={`Choice ${k + 1} is right`} checked={q.answerIndex === k} onChange={() => set(i, { answerIndex: k })} />
                  <input aria-label={`Choice ${k + 1}`} placeholder={`Choice ${k + 1}`} value={c} onChange={(e) => set(i, { choices: q.choices.map((x, j) => (j === k ? e.target.value : x)) })} className="input flex-1 py-1" />
                  {q.choices.length > 2 && (
                    <button type="button" aria-label={`Remove choice ${k + 1}`} onClick={() => set(i, { choices: q.choices.filter((_, j) => j !== k), answerIndex: q.answerIndex === k ? 0 : q.answerIndex > k ? q.answerIndex - 1 : q.answerIndex })} className="text-muted hover:text-error"><X size={14} /></button>
                  )}
                </div>
              ))}
              {q.choices.length < 8 && (
                <button type="button" onClick={() => set(i, { choices: [...q.choices, ''] })} className="text-xs text-blue hover:underline">+ Add a choice</button>
              )}
            </fieldset>
            <input aria-label={`Explanation for question ${i + 1}`} placeholder="Why it is right (optional, shown after answering)" value={q.explanation ?? ''} onChange={(e) => set(i, { explanation: e.target.value })} className="input w-full" />
          </div>
        </Panel>
      ))}

      <div className="flex flex-wrap gap-2">
        {qs.length < 50 && <button type="button" onClick={() => setQs((all) => [...all, blankQuestion()])} className="btn-ghost px-3 py-1.5 text-sm"><Plus size={15} aria-hidden />Add question</button>}
        <button disabled={ctx.busy || !ready} className="btn-primary">Save quiz</button>
      </div>
    </form>
  );
}

function TakeQuiz({ ctx, quiz, onClose }: { ctx: Ctx; quiz: Quiz; onClose: () => void }) {
  const [answers, setAnswers] = useState<number[]>(() => quiz.questions.map(() => -1));
  const [result, setResult] = useState<AttemptResult | null>(null);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-ink">{quiz.title}</h2>
        <button onClick={onClose} className="btn-ghost">Back to quizzes</button>
      </div>

      {result && (
        <div className={`rounded-xl border px-5 py-4 ${result.score === result.total ? 'border-success/40 bg-success/10' : 'border-line bg-surface'}`} role="status">
          <p className="font-semibold text-ink">You scored {result.score} of {result.total}.</p>
          <p className="mt-1 text-sm text-muted">
            {[
              result.mastered ? 'Topic marked mastered in My Planner.' : '',
              result.newMistakes ? `${result.newMistakes} wrong answer${result.newMistakes > 1 ? 's' : ''} added to your mistake notebook.` : '',
              result.putRight ? `${result.putRight} earlier mistake${result.putRight > 1 ? 's' : ''} put right.` : '',
            ].filter(Boolean).join(' ') || 'Nothing new for your mistake notebook.'}
          </p>
          <button onClick={() => { setResult(null); setAnswers(quiz.questions.map(() => -1)); }} className="btn-ghost mt-3">Try again</button>
        </div>
      )}

      {quiz.questions.map((q, i) => {
        const r = result?.results[i];
        return (
          <Panel key={q.id ?? i}>
            <fieldset className="p-5">
              <legend className="mb-3 font-medium text-ink"><span className="mr-2 text-muted">{i + 1}.</span>{q.prompt}</legend>
              <div className="space-y-2">
                {q.choices.map((c, k) => {
                  const picked = answers[i] === k;
                  const tone = r ? (k === r.answerIndex ? 'border-success bg-success/10' : picked ? 'border-error bg-error/10' : 'border-line') : picked ? 'border-blue bg-blue-pale' : 'border-line hover:border-blue';
                  return (
                    <label key={k} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${tone}`}>
                      <input type="radio" name={`q-${i}`} checked={picked} disabled={!!result} onChange={() => setAnswers((a) => a.map((x, j) => (j === i ? k : x)))} />
                      {c}
                    </label>
                  );
                })}
              </div>
              {r && !r.correct && r.explanation && <p className="mt-3 text-sm text-muted">{r.explanation}</p>}
            </fieldset>
          </Panel>
        );
      })}

      {!result && (
        <button
          disabled={ctx.busy}
          onClick={async () => { const r = await ctx.run(() => ctx.lib.attempt(quiz.id, answers)); if (r) setResult(r); }}
          className="btn-primary w-full"
        >
          Check answers{answers.includes(-1) ? ` (${answers.filter((a) => a < 0).length} unanswered)` : ''}
        </button>
      )}
    </div>
  );
}

// ---- Mistake notebook -----------------------------------------------------------------------

function Mistakes({ ctx, tick }: { ctx: Ctx; tick: number }) {
  const [resolved, setResolved] = useState(false);
  const [list, setList] = useState<Mistake[]>([]);
  const [form, setForm] = useState({ question: '', wrongAnswer: '', rightAnswer: '', note: '' });
  const [labels, setLabels] = useState({ courseId: '', topicId: '' });

  useEffect(() => {
    ctx.lib.mistakes(resolved).then(setList).catch(() => setList([]));
  }, [ctx.lib, resolved, tick]);

  return (
    <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[22rem_1fr]">
      <Panel>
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
          <h2 className="font-semibold text-ink">Log a mistake</h2>
          <textarea aria-label="Question" placeholder="The question you got wrong" value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} rows={2} className="input w-full" />
          <input aria-label="Your answer" placeholder="What you answered (optional)" value={form.wrongAnswer} onChange={(e) => setForm({ ...form, wrongAnswer: e.target.value })} className="input w-full" />
          <input aria-label="Right answer" placeholder="The right answer" value={form.rightAnswer} onChange={(e) => setForm({ ...form, rightAnswer: e.target.value })} className="input w-full" />
          <input aria-label="Note" placeholder="Why, in your words (optional)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className="input w-full" />
          <LabelPicker courses={ctx.courses} value={labels} onChange={setLabels} />
          <button disabled={ctx.busy || !form.question.trim() || !form.rightAnswer.trim()} className="btn-primary w-full">Add to notebook</button>
          <p className="text-xs text-muted">Wrong quiz answers are added for you.</p>
        </form>
      </Panel>

      <Panel>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="font-semibold text-ink">Mistake notebook</h2>
          <div className="flex gap-1 text-sm" role="group" aria-label="Show">
            {[false, true].map((r) => (
              <button key={String(r)} onClick={() => setResolved(r)} aria-pressed={resolved === r} className={`rounded-full px-3 py-1 ${resolved === r ? 'bg-blue-pale text-blue' : 'text-muted'}`}>
                {r ? 'Put right' : 'Open'}
              </button>
            ))}
          </div>
        </div>
        {list.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted">{resolved ? 'Nothing put right yet.' : 'No open mistakes. Nice.'}</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((m) => (
              <li key={m.id} className="flex items-start gap-4 px-5 py-4">
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="text-sm font-medium text-ink">{m.question}</p>
                  {m.wrongAnswer && <p className="mt-1 text-sm text-error"><span className="text-muted">You said: </span>{m.wrongAnswer}</p>}
                  <p className="mt-0.5 text-sm text-success"><span className="text-muted">Right: </span>{m.rightAnswer}</p>
                  {m.note && <p className="mt-1 text-sm text-muted">{m.note}</p>}
                  <p className="mt-1 text-xs text-muted">{[ctx.courseName(m.courseId), m.source === 'quiz_question' ? 'From a quiz' : 'Added by you', dayLabel(m.createdAt.slice(0, 10))].filter(Boolean).join(' · ')}</p>
                </div>
                <button disabled={ctx.busy} onClick={() => ctx.run(() => ctx.lib.updateMistake(m.id, { resolved: !m.resolved }))} className="btn-ghost shrink-0">
                  {m.resolved ? 'Reopen' : 'Got it now'}
                </button>
                <button aria-label="Delete mistake" onClick={() => ctx.run(() => ctx.lib.removeMistake(m.id))} className="text-muted hover:text-error"><Trash2 size={14} /></button>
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
  const [list, setList] = useState<NoteListItem[]>([]);
  const [open, setOpen] = useState<Note | 'new' | null>(null);
  const [draft, setDraft] = useState({ title: '', body: '', courseId: '' });
  const [query, setQuery] = useState('');

  useEffect(() => {
    ctx.lib.notes().then(setList).catch(() => setList([]));
  }, [ctx.lib, tick]);

  const edit = (n: Note | 'new') => {
    setOpen(n);
    setDraft(n === 'new' ? { title: '', body: '', courseId: '' } : { title: n.title, body: n.body, courseId: n.courseId ?? '' });
  };
  const shown = list.filter((n) => !query || (n.title + ' ' + n.excerpt).toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="grid gap-6 [&>*]:min-w-0 lg:grid-cols-[20rem_1fr]">
      <Panel>
        <div className="space-y-2 border-b border-line p-3">
          <button onClick={() => edit('new')} className="btn-primary w-full"><Plus size={15} aria-hidden />New note</button>
          <input aria-label="Search notes" placeholder="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} className="input w-full" />
        </div>
        {shown.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">{list.length ? 'No note matches.' : 'No notes yet.'}</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((n) => (
              <li key={n.id}>
                <button
                  onClick={async () => { const full = await ctx.run(() => ctx.lib.note(n.id)); if (full) edit(full); }}
                  className={`w-full px-4 py-3 text-left hover:bg-bg-subtle ${open !== 'new' && open?.id === n.id ? 'bg-blue-pale' : ''}`}
                >
                  <p className="truncate text-sm font-medium text-ink">{n.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.excerpt || 'Empty note'}</p>
                  <p className="mt-1 text-[11px] text-muted">{[ctx.courseName(n.courseId), dayLabel(n.updatedAt.slice(0, 10))].filter(Boolean).join(' · ')}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        {open === null ? (
          <p className="px-6 py-16 text-center text-sm text-muted">Pick a note, or start a new one.</p>
        ) : (
          <form
            className="flex h-full flex-col gap-3 p-5"
            onSubmit={async (e) => {
              e.preventDefault();
              const body = { title: draft.title.trim(), body: draft.body, courseId: draft.courseId || null };
              const saved = await ctx.run(() => (open === 'new' ? ctx.lib.addNote(body) : ctx.lib.updateNote(open.id, body)));
              if (saved) setOpen(saved);
            }}
          >
            <input aria-label="Note title" placeholder="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="input w-full text-base font-medium" />
            <select aria-label="Course" value={draft.courseId} onChange={(e) => setDraft({ ...draft, courseId: e.target.value })} className="input w-full">
              <option value="">No course</option>
              {ctx.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            <textarea aria-label="Note" dir="auto" placeholder="Write your notes…" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={16} className="input min-h-72 w-full flex-1 leading-relaxed" />
            <div className="flex items-center gap-2">
              <button disabled={ctx.busy || !draft.title.trim()} className="btn-primary">Save</button>
              {open !== 'new' && (
                <button type="button" onClick={async () => { if (await ctx.run(() => ctx.lib.removeNote(open.id))) setOpen(null); }} className="btn-ghost text-error">Delete</button>
              )}
              {open !== 'new' && <span className="ml-auto text-xs text-muted">Saved {new Date(open.updatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>}
            </div>
          </form>
        )}
      </Panel>
    </div>
  );
}

// ---- Bits -----------------------------------------------------------------------------------

function Panel({ children }: { children: React.ReactNode }) {
  return <div className="overflow-hidden rounded-2xl border border-line bg-surface">{children}</div>;
}

function LabelPicker({ courses, value, onChange }: { courses: Course[]; value: { courseId: string; topicId: string }; onChange: (v: { courseId: string; topicId: string }) => void }) {
  const topics = courses.find((c) => c.id === value.courseId)?.topics ?? [];
  if (!courses.length) return <p className="text-xs text-muted">Add courses in My Planner to label what you study.</p>;
  return (
    <div className="grid grid-cols-2 gap-2">
      <select aria-label="Course" value={value.courseId} onChange={(e) => onChange({ courseId: e.target.value, topicId: '' })} className="input min-w-0">
        <option value="">No course</option>
        {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
      </select>
      <select aria-label="Topic" value={value.topicId} disabled={!topics.length} onChange={(e) => onChange({ ...value, topicId: e.target.value })} className="input min-w-0">
        <option value="">No topic</option>
        {topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
      </select>
    </div>
  );
}
