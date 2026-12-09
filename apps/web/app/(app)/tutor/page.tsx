'use client';

import katex from 'katex';
import 'katex/dist/katex.min.css';
import { BookmarkPlus, BookOpen, Bot, Check, History, Loader2, MessageSquarePlus, SendHorizonal, Trash2, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { coursesApi, type CourseSummary } from '@/lib/courses';
import { libraryApi } from '@/lib/library';
import { currentUniversity } from '@/lib/notifications';
import { messageOf } from '@/lib/planner';
import {
  documentsApi, MODES, tutorApi,
  type Citation, type DocumentText, type TutorMessage, type TutorMode, type TutorThread,
} from '@/lib/tutor';

export default function TutorPage() {
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => { currentUniversity().then(setUni); }, []);
  if (uni === undefined) return <p className="text-sm text-muted" role="status">Loading…</p>;
  if (uni === null) return <p className="text-sm text-muted">You are not a member of a university yet, so the AI Tutor has no courses to answer from.</p>;
  return <Tutor uni={uni} />;
}

const SUGGESTIONS = ['Summarise this week’s lecture notes', 'Explain the hardest topic simply', 'Give me three practice questions'];

function Tutor({ uni }: { uni: string }) {
  const client = useMemo(() => tutorApi(uni), [uni]);
  const docs = useMemo(() => documentsApi(uni), [uni]);
  const [ready, setReady] = useState<boolean | null>(null);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [threads, setThreads] = useState<TutorThread[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [courseId, setCourseId] = useState<string>('');
  const [mode, setMode] = useState<TutorMode>('explain');
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  /** The answer so far, while it streams in. */
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [source, setSource] = useState<Citation | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const loadThreads = useCallback(() => client.threads().then(setThreads).catch(() => {}), [client]);
  useEffect(() => {
    client.status().then((s) => setReady(s.ready)).catch(() => setReady(false));
    coursesApi(uni).list().then(setCourses).catch(() => {});
    loadThreads();
  }, [client, uni, loadThreads]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [messages, pending]);

  const open = async (id: string) => {
    setHistory(false);
    setError(null);
    try {
      const t = await client.thread(id);
      setThreadId(t.id);
      setMessages(t.messages);
      setCourseId(t.courseId ?? '');
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const fresh = () => { setThreadId(null); setMessages([]); setError(null); setHistory(false); };

  const ask = async (text = question) => {
    const q = text.trim();
    if (!q || pending) return;
    setPending(q);
    setDraft('');
    setQuestion('');
    setError(null);
    setNotice(null);
    let got = false;
    try {
      const r = await client.askStream({ question: q, mode, ...(threadId ? { threadId } : { courseId: courseId || null }) }, (t) => {
        got = true;
        setDraft((d) => d + t);
      });
      setThreadId(r.threadId);
      setMessages((m) => [...m, r.question, r.answer]);
      if (r.hintsOnly) setNotice('Your lecturers allow hints only for this course, so the tutor answered with hints.');
      loadThreads();
    } catch (e) {
      setError(messageOf(e));
      // Keep the question to try again, unless part of an answer already arrived (it may still be saved).
      if (!got) setQuestion(q);
    } finally {
      setPending(null);
      setDraft('');
    }
  };

  /** Keeps an answer as a Study Library note, with its sources listed under it. */
  const saveNote = async (question: string, m: TutorMessage) => {
    const title = (question || 'AI Tutor answer').replace(/\s+/g, ' ').slice(0, 150);
    const sources = m.citations.length ? `\n\n---\nSources:\n${m.citations.map((c) => `[${c.n}] ${c.title}, page ${c.page}`).join('\n')}` : '';
    await libraryApi(uni).addNote({ title, body: `${m.content}${sources}` });
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this conversation?')) return;
    await client.remove(id).catch(() => {});
    if (id === threadId) fresh();
    loadThreads();
  };

  const courseName = (id: string | null) => {
    const c = courses.find((x) => x.id === id);
    return c ? `${c.code} · ${c.title}` : 'All my courses';
  };
  const locked = !!threadId;

  return (
    <div className="flex gap-6">
      {/* Conversations: a column on desktop, a panel on phones. */}
      <aside className={`${history ? 'fixed inset-0 z-20 flex flex-col bg-bg p-4' : 'hidden'} md:static md:z-auto md:flex md:w-60 md:shrink-0 md:flex-col md:bg-transparent md:p-0`}>
        <div className="mb-3 flex items-center gap-2">
          <button onClick={fresh} className="btn-primary flex-1 justify-center"><MessageSquarePlus size={15} aria-hidden />New conversation</button>
          <button onClick={() => setHistory(false)} aria-label="Close conversations" className="rounded-lg p-2 text-muted hover:bg-bg-subtle md:hidden"><X size={18} /></button>
        </div>
        <h2 className="mb-1 px-1 text-xs font-medium uppercase tracking-wide text-muted">Conversations</h2>
        <ul className="-mx-1 flex-1 space-y-0.5 overflow-y-auto md:max-h-[70vh]">
          {threads.map((t) => (
            <li key={t.id} className="group flex items-center">
              <button onClick={() => open(t.id)} aria-current={t.id === threadId ? 'true' : undefined} className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left ${t.id === threadId ? 'bg-blue-pale text-blue' : 'text-ink hover:bg-bg-subtle'}`}>
                <span className="block truncate text-sm">{t.title}</span>
                <span className="block truncate text-xs text-muted">{courseName(t.courseId)}</span>
              </button>
              <button onClick={() => remove(t.id)} aria-label={`Delete conversation ${t.title}`} className="p-1.5 text-muted opacity-100 hover:text-error md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"><Trash2 size={14} /></button>
            </li>
          ))}
          {!threads.length && <li className="px-2 py-1.5 text-sm text-muted">Your conversations will be listed here. Only you can see them.</li>}
        </ul>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-ink">AI Tutor</h1>
            <p className="mt-1 text-sm text-muted">Answers from your course materials, with the page each part comes from.</p>
          </div>
          <button onClick={() => setHistory(true)} className="btn-ghost shrink-0 px-3 py-1.5 text-sm md:hidden"><History size={15} aria-hidden />History</button>
        </div>

        {ready === false && (
          <p className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-ink" role="status">
            The AI Tutor is not set up yet. The server needs a Gemini API key (GEMINI_API_KEY) before it can answer. Your courses’ materials are ready for it.
          </p>
        )}

        <div className="flex-1 space-y-5 pb-4" aria-live="polite" aria-busy={!!pending}>
          {!messages.length && !pending && (
            <div className="rounded-2xl border border-dashed border-line px-6 py-10 text-center">
              <Bot size={28} className="mx-auto text-blue" aria-hidden />
              <p className="mt-3 font-medium text-ink">Ask about anything in your courses</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted">The tutor searches the materials your lecturers have shared and cites them. When they don’t cover a question, it says so before answering from general knowledge.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button key={s} disabled={!ready} onClick={() => ask(s)} className="rounded-full border border-line px-3 py-1.5 text-sm text-ink hover:bg-bg-subtle disabled:opacity-50">{s}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) =>
            m.role === 'user' ? <Question key={m.id} text={m.content} /> : <Answer key={m.id} m={m} question={messages[i - 1]?.role === 'user' ? messages[i - 1]!.content : ''} onCite={setSource} onSave={saveNote} />,
          )}
          {pending && (
            <>
              <Question text={pending} />
              {draft ? (
                <div className="flex gap-3">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-pale text-blue" aria-hidden><Bot size={15} /></span>
                  <div className="min-w-0 flex-1" aria-busy="true">
                    <Markdown text={draft} cite={() => undefined} onCite={() => {}} />
                    <span className="mt-1 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-blue/60 align-middle" aria-hidden />
                  </div>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted" role="status"><Loader2 size={15} className="animate-spin" aria-hidden />Searching your materials…</p>
              )}
            </>
          )}
          {notice && <p className="rounded-lg border border-line bg-bg-subtle px-4 py-2 text-xs text-muted" role="status">{notice}</p>}
          {error &&<p className="rounded-lg border border-error/40 bg-error/10 px-4 py-3 text-sm text-ink" role="alert">{error}</p>}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); ask(); }}
          className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] rounded-2xl border border-line bg-surface p-3 shadow-sm md:bottom-4"
        >
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="tutor-course">Course</label>
            <select id="tutor-course" value={courseId} disabled={locked} onChange={(e) => setCourseId(e.target.value)} title={locked ? 'A conversation stays on its course. Start a new one to change it.' : undefined} className="input max-w-full py-1 text-sm sm:max-w-64">
              <option value="">All my courses</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.title}</option>)}
            </select>
            <div role="radiogroup" aria-label="Explanation mode" className="flex flex-wrap gap-1">
              {MODES.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} aria-label={m.label} title={m.about} onClick={() => setMode(m.id)} className={`rounded-full px-2.5 py-1 text-xs font-medium ${mode === m.id ? 'bg-blue text-white' : 'bg-bg-subtle text-muted hover:text-ink'}`}>
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-end gap-2">
            <textarea
              aria-label="Your question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }}
              placeholder={ready === false ? 'The AI Tutor is not set up yet' : 'Ask a question…'}
              disabled={ready === false}
              maxLength={4000}
              rows={2}
              className="input min-h-11 flex-1 resize-none"
            />
            <button disabled={!question.trim() || !!pending || !ready} aria-label="Send" className="btn-primary h-11 px-3"><SendHorizonal size={17} aria-hidden /></button>
          </div>
        </form>
      </section>

      {source && <SourcePanel c={source} docs={docs} onClose={() => setSource(null)} />}
    </div>
  );
}

function Question({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-blue px-4 py-2.5 text-sm text-white">{text}</p>
    </div>
  );
}

function Answer({ m, question, onCite, onSave }: { m: TutorMessage; question: string; onCite: (c: Citation) => void; onSave: (question: string, m: TutorMessage) => Promise<void> }) {
  const byN = new Map(m.citations.map((c) => [c.n, c]));
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const save = async () => {
    setSaved('saving');
    try {
      await onSave(question, m);
      setSaved('saved');
    } catch {
      setSaved('failed');
    }
  };
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-pale text-blue" aria-hidden><Bot size={15} /></span>
      <div className="min-w-0 flex-1">
        <Markdown text={m.content} cite={(n) => byN.get(n)} onCite={onCite} />
        {m.citations.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {m.citations.map((c) => (
              <button key={c.n} onClick={() => onCite(c)} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink hover:border-blue">
                <b className="text-blue">{c.n}</b><span className="truncate">{c.title}</span><span className="shrink-0 text-muted">p. {c.page}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted">Not from your course materials.</p>
        )}
        <div className="mt-2 flex items-center gap-2 text-xs">
          {m.mode === 'hints' && <span className="rounded-full bg-bg-subtle px-2 py-0.5 text-muted">Hints only</span>}
          {saved === 'saved' ? (
            <a href="/library" className="inline-flex items-center gap-1 text-success hover:underline"><Check size={13} aria-hidden />Saved to your Study Library</a>
          ) : (
            <button onClick={save} disabled={saved === 'saving'} className="inline-flex items-center gap-1 text-muted hover:text-blue disabled:opacity-50">
              <BookmarkPlus size={13} aria-hidden />{saved === 'saving' ? 'Saving…' : 'Save to Library'}
            </button>
          )}
          {saved === 'failed' && <span className="text-error" role="alert">Couldn’t save. Try again.</span>}
        </div>
      </div>
    </div>
  );
}

/** A formula typeset with KaTeX. Bad LaTeX is shown as written rather than failing; KaTeX escapes everything it outputs. */
function Formula({ tex, display = false }: { tex: string; display?: boolean }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false, output: 'htmlAndMathml' }), [tex, display]);
  return <span className={display ? 'block overflow-x-auto py-1 text-center' : undefined} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A small Markdown subset: paragraphs, lists, headings, code, bold, italics, and [n] citations. */
function Markdown({ text, cite, onCite }: { text: string; cite: (n: number) => Citation | undefined; onCite: (c: Citation) => void }) {
  const inline = (s: string, key: string): React.ReactNode[] => {
    const parts = s.split(/(\$\$[^$]+\$\$|\$[^$\n]+\$|\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}\]|\*[^*\s][^*]*\*)/g);
    return parts.map((p, i) => {
      const k = `${key}-${i}`;
      if (/^\$\$[^$]+\$\$$/.test(p)) return <Formula key={k} tex={p.slice(2, -2)} display />;
      if (/^\$[^$]+\$$/.test(p)) return <Formula key={k} tex={p.slice(1, -1)} />;
      if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={k}>{inline(p.slice(2, -2), k)}</strong>;
      if (/^`[^`]+`$/.test(p)) return <code key={k} className="rounded bg-bg-subtle px-1 font-mono text-[0.85em]">{p.slice(1, -1)}</code>;
      if (/^\*[^*]+\*$/.test(p)) return <em key={k}>{inline(p.slice(1, -1), k)}</em>;
      const m = /^\[(\d{1,2})\]$/.exec(p);
      if (m) {
        const c = cite(Number(m[1]));
        return c ? (
          <button key={k} onClick={() => onCite(c)} aria-label={`Source ${c.n}: ${c.title}, page ${c.page}`} className="mx-0.5 rounded bg-blue-pale px-1 align-super text-[0.7em] font-semibold text-blue hover:bg-blue hover:text-white">{c.n}</button>
        ) : null;
      }
      return <Fragment key={k}>{p}</Fragment>;
    });
  };

  const blocks: React.ReactNode[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!;
    if (line.startsWith('```')) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith('```'); i++) body.push(lines[i]!);
      i++;
      blocks.push(<pre key={i} className="overflow-x-auto rounded-lg bg-bg-subtle p-3 font-mono text-xs">{body.join('\n')}</pre>);
    } else if (line.trim().startsWith('$$')) {
      // A display formula, on one line or several, up to the closing $$.
      const body = [line.trim()];
      i++;
      while (!/\$\$\s*$/.test(body.join(' ').slice(2)) && i < lines.length) body.push(lines[i++]!.trim());
      blocks.push(<Formula key={i} tex={body.join(' ').trim().replace(/^\$\$|\$\$$/g, '')} display />);
    } else if (/^\s*[-*] /.test(line) || /^\s*\d+[.)] /.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      for (; i < lines.length && (ordered ? /^\s*\d+[.)] /.test(lines[i]!) : /^\s*[-*] /.test(lines[i]!)); i++) items.push(lines[i]!.replace(/^\s*(?:[-*]|\d+[.)]) /, ''));
      // A numbered list broken up by bullets or a formula carries on from its own number, not from 1.
      const start = ordered ? Number(/^\s*(\d+)/.exec(line)![1]) : undefined;
      blocks.push(
        ordered ? (
          <ol key={i} start={start} className="list-decimal space-y-1 pl-5">{items.map((it, j) => <li key={j}>{inline(it, `${i}-${j}`)}</li>)}</ol>
        ) : (
          <ul key={i} className="list-disc space-y-1 pl-5">{items.map((it, j) => <li key={j}>{inline(it, `${i}-${j}`)}</li>)}</ul>
        ),
      );
    } else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      blocks.push(<hr key={i} className="border-line" />);
      i++;
    } else if (/^#{1,4} /.test(line)) {
      blocks.push(<p key={i} className="font-semibold text-ink">{inline(line.replace(/^#+ /, ''), String(i))}</p>);
      i++;
    } else if (!line.trim()) {
      i++;
    } else {
      const para: string[] = [];
      for (; i < lines.length && lines[i]!.trim() && !/^(```|#{1,4} |\s*[-*] |\s*\d+[.)] |\s*\$\$|\s*---)/.test(lines[i]!); i++) para.push(lines[i]!);
      blocks.push(<p key={i}>{inline(para.join(' '), String(i))}</p>);
    }
  }
  return <div className="space-y-3 text-sm leading-relaxed text-ink">{blocks}</div>;
}

/** The cited passage, and the rest of its page, beside the conversation. */
function SourcePanel({ c, docs, onClose }: { c: Citation; docs: ReturnType<typeof documentsApi>; onClose: () => void }) {
  const [doc, setDoc] = useState<DocumentText | null | undefined>(undefined);
  useEffect(() => {
    setDoc(undefined);
    docs.text(c.documentId).then(setDoc).catch(() => setDoc(null));
  }, [docs, c.documentId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const page = doc?.passages.filter((p) => p.page === c.page) ?? [];

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-ink/20" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={`Source ${c.n}`} onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-md flex-col bg-surface shadow-xl">
        <div className="flex items-start gap-3 border-b border-line p-4">
          <BookOpen size={18} className="mt-0.5 text-blue" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-blue">Source {c.n}</p>
            <h2 className="truncate font-semibold text-ink">{c.title}</h2>
            <p className="text-xs text-muted">Page {c.page}{doc ? ` of ${doc.pageCount}` : ''}</p>
          </div>
          <button onClick={onClose} aria-label="Close source" className="rounded-lg p-1.5 text-muted hover:bg-bg-subtle"><X size={18} /></button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm leading-relaxed">
          {doc === undefined && <p className="text-muted" role="status">Loading the page…</p>}
          {doc === null && (
            <>
              <p className="text-muted">This document is no longer available. The quote the tutor used:</p>
              <blockquote className="border-l-2 border-blue pl-3 text-ink">{c.quote}</blockquote>
            </>
          )}
          {doc && page.map((p) => (
            <p key={p.id} className={p.id === c.chunkId ? 'rounded-lg bg-blue-pale p-2 text-ink' : 'text-muted'}>{p.text}</p>
          ))}
        </div>
      </aside>
    </div>
  );
}
