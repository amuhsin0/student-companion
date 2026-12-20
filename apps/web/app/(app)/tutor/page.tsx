'use client';

import katex from 'katex';
import 'katex/dist/katex.min.css';
import {
  BookmarkPlus, BookOpen, Check, History, Lightbulb, ListChecks, MessageSquarePlus, NotebookText, SendHorizonal, Sparkles, Trash2, X,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '@/components/i18n-provider';
import { unisolate } from '@/lib/i18n/format';
import { coursesApi, type CourseSummary } from '@/lib/courses';
import { EmptyState, ErrorNote, LoadingBlock, PageHeader, Star, cssVars } from '@/components/ui';
import { libraryApi } from '@/lib/library';
import { currentUniversity } from '@/lib/me';
import {
  documentsApi, MODES, TUTOR_DRAFT_KEY, tutorApi,
  type Citation, type DocumentText, type TutorMessage, type TutorMode, type TutorThread,
} from '@/lib/tutor';

export default function TutorPage() {
  const { t } = useI18n();
  const [uni, setUni] = useState<string | null | undefined>(undefined);
  useEffect(() => { currentUniversity().then(setUni); }, []);
  if (uni === undefined) return <><PageHeader icon={Sparkles} tone="violet" title={t.nav.items.tutor.label} subtitle={t.tutor.subtitle} /><LoadingBlock label={t.tutor.loading} rows={3} /></>;
  if (uni === null) return <><PageHeader icon={Sparkles} tone="violet" title={t.nav.items.tutor.label} subtitle={t.tutor.subtitle} /><EmptyState title={t.tutor.noCoursesTitle} body={t.tutor.noUniBody} /></>;
  return <Tutor uni={uni} />;
}

const SUGGESTION_ICONS = [NotebookText, Lightbulb, ListChecks];
const calm = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function Tutor({ uni }: { uni: string }) {
  const { t, fill, err } = useI18n();
  const tu = t.tutor;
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

  // A question asked from the dashboard arrives filled in, ready to send.
  useEffect(() => {
    try {
      const draft = sessionStorage.getItem(TUTOR_DRAFT_KEY);
      if (draft) {
        sessionStorage.removeItem(TUTOR_DRAFT_KEY);
        setQuestion(draft);
      }
    } catch {
      // Storage refused: nothing to fill in.
    }
  }, []);
  const loadThreads = useCallback(() => client.threads().then(setThreads).catch(() => {}), [client]);
  useEffect(() => {
    client.status().then((s) => setReady(s.ready)).catch(() => setReady(false));
    coursesApi(uni).list().then(setCourses).catch(() => {});
    loadThreads();
  }, [client, uni, loadThreads]);
  useEffect(() => {
    const el = endRef.current;
    if (!el) return;
    const nearEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 260;
    if (draft && !nearEnd) return;
    el.scrollIntoView({ block: 'end', behavior: draft || calm() ? 'auto' : 'smooth' });
  }, [messages, pending, draft]);

  const open = async (id: string) => {
    setHistory(false);
    setError(null);
    try {
      const th = await client.thread(id);
      setThreadId(th.id);
      setMessages(th.messages);
      setCourseId(th.courseId ?? '');
    } catch (e) {
      setError(err(e));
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
      const r = await client.askStream({ question: q, mode, ...(threadId ? { threadId } : { courseId: courseId || null }) }, (piece) => {
        got = true;
        setDraft((d) => d + piece);
      });
      setThreadId(r.threadId);
      setMessages((m) => [...m, r.question, r.answer]);
      if (r.hintsOnly) setNotice(tu.hintsOnlyNotice);
      loadThreads();
    } catch (e) {
      setError(err(e));
      // Keep the question to try again, unless part of an answer already arrived (it may still be saved).
      if (!got) setQuestion(q);
    } finally {
      setPending(null);
      setDraft('');
    }
  };

  /** Keeps an answer as a Study Library note, with its sources listed under it. */
  const saveNote = async (question: string, m: TutorMessage) => {
    const title = (question || tu.noteTitle).replace(/\s+/g, ' ').slice(0, 150);
    const sources = m.citations.length ? `\n\n---\n${tu.sources}\n${m.citations.map((c) => fill(tu.sourceLine, { n: c.n, title: c.title, page: c.page })).join('\n')}` : '';
    await libraryApi(uni).addNote({ title, body: unisolate(`${m.content}${sources}`) });
  };

  const remove = async (id: string) => {
    if (!confirm(tu.deleteConfirm)) return;
    await client.remove(id).catch(() => {});
    if (id === threadId) fresh();
    loadThreads();
  };

  const courseName = (id: string | null) => {
    const c = courses.find((x) => x.id === id);
    return c ? `${c.code}${t.common.dot}${c.title}` : tu.allCourses;
  };
  const locked = !!threadId;

  return (
    <div className="flex gap-6">
      {/* Conversations: a column on desktop, a panel on phones. */}
      <aside className={`${history ? 'fade-in fixed inset-0 z-40 flex flex-col bg-bg p-4' : 'hidden'} md:sticky md:top-6 md:z-auto md:flex md:h-fit md:w-64 md:shrink-0 md:flex-col md:bg-transparent md:p-0`}>
        <div className="mb-3 flex items-center gap-2">
          <button onClick={fresh} className="btn-primary flex-1 justify-center"><MessageSquarePlus size={15} aria-hidden />{tu.newConversation}</button>
          <button onClick={() => setHistory(false)} aria-label={tu.closeConversations} className="rounded-lg p-2 text-muted hover:bg-bg-subtle md:hidden"><X size={18} /></button>
        </div>
        <div className="card flex min-h-0 flex-1 flex-col p-2">
        <h2 className="mb-1 px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-muted">{tu.conversations}</h2>
        <ul className="flex-1 space-y-0.5 overflow-y-auto md:max-h-[68vh]">
          {threads.map((th) => (
            <li key={th.id} className="group relative flex items-center">
              {th.id === threadId && <span aria-hidden className="tone-violet absolute inset-y-1.5 start-0 w-1 rounded-full" />}
              <button onClick={() => open(th.id)} aria-current={th.id === threadId ? 'true' : undefined} className={`min-w-0 flex-1 rounded-xl px-3 py-2 text-start transition-colors ${th.id === threadId ? 'bg-ai/10 text-ink' : 'text-ink hover:bg-bg-subtle'}`}>
                <span dir="auto" className="block truncate text-sm font-medium">{th.title}</span>
                <span className="block truncate text-xs text-muted">{courseName(th.courseId)}</span>
              </button>
              <button onClick={() => remove(th.id)} aria-label={fill(tu.deleteConversationAria, { title: th.title })} className="rounded-lg p-1.5 text-muted opacity-100 transition-colors hover:bg-error/10 hover:text-error md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"><Trash2 size={14} /></button>
            </li>
          ))}
          {!threads.length && <li className="px-2 py-1.5 text-sm text-muted">{tu.noConversations}</li>}
        </ul>
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <PageHeader icon={Sparkles} tone="violet" title={t.nav.items.tutor.label} subtitle={tu.subtitle}>
          <button onClick={() => setHistory(true)} className="btn-ghost md:hidden"><History size={15} aria-hidden />{tu.history}</button>
        </PageHeader>

        {ready === false && (
          <p className="mb-4 rounded-2xl border border-warning/30 bg-gold-soft/60 px-4 py-3 text-sm text-ink" role="status">
            {tu.notSetUp}
          </p>
        )}

        <div className="flex-1 space-y-5 pb-4" aria-live="polite" aria-busy={!!pending}>
          {!messages.length && !pending && (
            <div className="brand-panel brand-card relative overflow-hidden rounded-[28px] px-6 py-10 text-center">
              <span aria-hidden className="pointer-events-none absolute -start-16 -top-16 size-56 rounded-full bg-white/10 blur-3xl" />
              <span aria-hidden className="pointer-events-none absolute -bottom-20 -end-10 size-56 rounded-full bg-white/10 blur-3xl" />
              <TutorOrb />
              <p className="relative mt-5 text-xl font-extrabold text-white">{tu.emptyTitle}</p>
              <p className="relative mx-auto mt-1 max-w-md text-sm text-white/80">{tu.emptyBody}</p>
              <div className="@container relative mt-6">
              <div className="grid gap-2 text-start @2xl:grid-cols-3">
                {tu.suggestions.map((text, i) => {
                  const Icon = SUGGESTION_ICONS[i % SUGGESTION_ICONS.length]!;
                  return (
                    <button
                      key={text}
                      disabled={!ready}
                      onClick={() => ask(text)}
                      className="msg-in app-lift flex items-start gap-2.5 rounded-2xl border border-white/20 bg-white/10 p-3 text-sm font-semibold text-white backdrop-blur-sm hover:bg-white/20 disabled:pointer-events-none disabled:opacity-50"
                      style={{ animationDelay: `${200 + i * 80}ms` }}
                    >
                      <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/20 text-white"><Icon size={15} /></span>
                      <span className="min-w-0 flex-1 pt-0.5 text-start [overflow-wrap:anywhere]">{text}</span>
                    </button>
                  );
                })}
              </div>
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
                  <TutorAvatar />
                  <div data-text className="min-w-0 flex-1 rounded-2xl rounded-ss-md border border-line bg-surface px-4 py-3 shadow-sm" aria-busy="true">
                    <Markdown text={draft} cite={() => undefined} onCite={() => {}} />
                    <span className="mt-1 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-ai/70 align-middle" aria-hidden />
                  </div>
                </div>
              ) : (
                <div className="msg-in flex items-center gap-3" role="status">
                  <TutorAvatar />
                  <div className="flex items-center gap-3 rounded-2xl rounded-ss-md border border-line bg-surface px-4 py-3 text-sm text-muted shadow-sm">
                    <span aria-hidden className="typing flex gap-1"><span className="size-1.5 rounded-full bg-ai" /><span className="size-1.5 rounded-full bg-ai" /><span className="size-1.5 rounded-full bg-ai" /></span>
                    {tu.searching}
                  </div>
                </div>
              )}
            </>
          )}
          {notice && <p className="fade-in rounded-xl border border-line bg-bg-subtle px-4 py-2 text-xs text-muted" role="status">{notice}</p>}
          {error && <ErrorNote text={error} />}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); ask(); }}
          className="glass-panel sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] rounded-3xl p-3 ring-1 ring-ai/10 md:bottom-4"
        >
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="tutor-course">{t.setup.course}</label>
            <select id="tutor-course" value={courseId} disabled={locked} onChange={(e) => setCourseId(e.target.value)} title={locked ? tu.lockedTitle : undefined} className="input max-w-full py-1 text-sm sm:max-w-64">
              <option value="">{tu.allCourses}</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code}{t.common.dot}{c.title}</option>)}
            </select>
            <div role="radiogroup" aria-label={tu.modeLabel} className="flex flex-wrap gap-1">
              {MODES.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} aria-label={tu.modes[m].label} title={tu.modes[m].about} onClick={() => setMode(m)} className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-all active:scale-95 ${mode === m ? 'tone-violet text-white shadow-sm' : 'bg-bg-subtle text-muted hover:text-ink'}`}>
                  {tu.modes[m].label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-end gap-2">
            <textarea
              dir="auto"
              aria-label={tu.question}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }}
              placeholder={ready === false ? tu.notSetUpPlaceholder : tu.askPlaceholder}
              disabled={ready === false}
              maxLength={4000}
              rows={2}
              className="input min-h-11 flex-1 resize-none"
            />
            <button disabled={!question.trim() || !!pending || !ready} aria-label={t.courses.send} className="btn-primary size-11 shrink-0 justify-center p-0"><SendHorizonal size={17} aria-hidden className="rtl:-scale-x-100" /></button>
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
      <p dir="auto" className="msg-in tone-navy max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-ee-md px-4 py-2.5 text-sm text-white shadow-md">{text}</p>
    </div>
  );
}

function Answer({ m, question, onCite, onSave }: { m: TutorMessage; question: string; onCite: (c: Citation) => void; onSave: (question: string, m: TutorMessage) => Promise<void> }) {
  const { t, fill } = useI18n();
  const tu = t.tutor;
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
    <div className="msg-in flex gap-3">
      <TutorAvatar />
      <div data-text className="min-w-0 flex-1 rounded-2xl rounded-ss-md border border-line bg-surface px-4 py-3 shadow-sm">
        <Markdown text={m.content} cite={(n) => byN.get(n)} onCite={onCite} />
        {m.citations.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {m.citations.map((c) => (
              <button key={c.n} onClick={() => onCite(c)} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-bg-subtle px-2 py-1 text-xs text-ink transition-colors hover:border-blue hover:bg-blue-pale">
                <b className="grid size-4 shrink-0 place-items-center rounded bg-blue-fill text-[10px] text-white">{c.n}</b><span dir="auto" className="truncate">{c.title}</span><span className="shrink-0 text-muted">{fill(tu.pageShort, { n: c.page })}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted">{tu.notFromMaterials}</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-xs">
          {m.mode === 'hints' && <span className="chip bg-gold-soft text-gold-ink">{tu.modes.hints.label}</span>}
          {saved === 'saved' ? (
            <a href="/library" className="pop-in inline-flex items-center gap-1 font-medium text-success hover:underline"><Check size={13} aria-hidden />{tu.savedToLibrary}</a>
          ) : (
            <button onClick={save} disabled={saved === 'saving'} className="inline-flex items-center gap-1 text-muted hover:text-blue disabled:opacity-50">
              <BookmarkPlus size={13} aria-hidden />{saved === 'saving' ? t.common.saving : tu.saveToLibrary}
            </button>
          )}
          {saved === 'failed' && <span className="text-error" role="alert">{tu.saveFailed}</span>}
        </div>
      </div>
    </div>
  );
}

/** A formula typeset with KaTeX. Bad LaTeX is shown as written rather than failing; KaTeX escapes everything it outputs. */
function Formula({ tex, display = false }: { tex: string; display?: boolean }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false, output: 'htmlAndMathml' }), [tex, display]);
  return <span dir="ltr" className={display ? 'block overflow-x-auto py-1 text-center' : undefined} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** A small Markdown subset: paragraphs, lists, headings, code, bold, italics, and [n] citations. */
function Markdown({ text, cite, onCite }: { text: string; cite: (n: number) => Citation | undefined; onCite: (c: Citation) => void }) {
  const { t, fill } = useI18n();
  const inline = (s: string, key: string): React.ReactNode[] => {
    const parts = s.split(/(\$\$[^$]+\$\$|\$[^$\n]+\$|\*\*[^*]+\*\*|`[^`]+`|\[\d{1,2}\]|\*[^*\s][^*]*\*)/g);
    return parts.map((p, i) => {
      const k = `${key}-${i}`;
      if (/^\$\$[^$]+\$\$$/.test(p)) return <Formula key={k} tex={p.slice(2, -2)} display />;
      if (/^\$[^$]+\$$/.test(p)) return <Formula key={k} tex={p.slice(1, -1)} />;
      if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={k}>{inline(p.slice(2, -2), k)}</strong>;
      if (/^`[^`]+`$/.test(p)) return <code key={k} dir="ltr" className="rounded bg-bg-subtle px-1 font-mono text-[0.85em]">{p.slice(1, -1)}</code>;
      if (/^\*[^*]+\*$/.test(p)) return <em key={k}>{inline(p.slice(1, -1), k)}</em>;
      const m = /^\[(\d{1,2})\]$/.exec(p);
      if (m) {
        const c = cite(Number(m[1]));
        return c ? (
          <button key={k} onClick={() => onCite(c)} aria-label={fill(t.tutor.sourceAria, { n: c.n, title: c.title, page: c.page })} className="mx-0.5 rounded bg-blue-pale px-1 align-super text-[0.7em] font-semibold text-blue hover:bg-blue-fill hover:text-white">{c.n}</button>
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
      blocks.push(<pre key={i} dir="ltr" className="overflow-x-auto rounded-lg bg-bg-subtle p-3 font-mono text-xs">{body.join('\n')}</pre>);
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
          <ol key={i} dir="auto" start={start} className="list-decimal space-y-1 ps-5">{items.map((it, j) => <li key={j}>{inline(it, `${i}-${j}`)}</li>)}</ol>
        ) : (
          <ul key={i} dir="auto" className="list-disc space-y-1 ps-5">{items.map((it, j) => <li key={j}>{inline(it, `${i}-${j}`)}</li>)}</ul>
        ),
      );
    } else if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      blocks.push(<hr key={i} className="border-line" />);
      i++;
    } else if (/^#{1,4} /.test(line)) {
      blocks.push(<p key={i} dir="auto" className="font-semibold text-ink">{inline(line.replace(/^#+ /, ''), String(i))}</p>);
      i++;
    } else if (!line.trim()) {
      i++;
    } else {
      const para: string[] = [];
      for (; i < lines.length && lines[i]!.trim() && !/^(```|#{1,4} |\s*[-*] |\s*\d+[.)] |\s*\$\$|\s*---)/.test(lines[i]!); i++) para.push(lines[i]!);
      blocks.push(<p key={i} dir="auto">{inline(para.join(' '), String(i))}</p>);
    }
  }
  return <div className="space-y-3 text-sm leading-relaxed text-ink">{blocks}</div>;
}

/** The cited passage, and the rest of its page, beside the conversation. */
function SourcePanel({ c, docs, onClose }: { c: Citation; docs: ReturnType<typeof documentsApi>; onClose: () => void }) {
  const { t, fill } = useI18n();
  const tu = t.tutor;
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
    <div className="fade-in fixed inset-0 z-50 flex justify-end bg-[#0b1433]/40 backdrop-blur-[2px]" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={fill(tu.sourceN, { n: c.n })} onClick={(e) => e.stopPropagation()} className="sheet-in flex h-full w-full max-w-md flex-col bg-surface-solid shadow-2xl">
        <div className="flex items-start gap-3 border-b border-line p-4">
          <span aria-hidden className="tone-blue grid size-9 shrink-0 place-items-center rounded-xl text-white"><BookOpen size={17} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-blue">{fill(tu.sourceN, { n: c.n })}</p>
            <h2 dir="auto" className="truncate font-semibold text-ink">{c.title}</h2>
            <p className="text-xs text-muted">{doc ? fill(tu.pageOf, { page: c.page, total: doc.pageCount }) : fill(tu.pageN, { page: c.page })}</p>
          </div>
          <button onClick={onClose} aria-label={tu.closeSource} autoFocus className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><X size={18} /></button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm leading-relaxed">
          {doc === undefined && <div role="status" className="space-y-2"><span className="sr-only">{tu.loadingPage}</span><div className="skeleton h-4 w-5/6" /><div className="skeleton h-4 w-2/3" /><div className="skeleton h-4 w-3/4" /></div>}
          {doc === null && (
            <>
              <p className="text-muted">{tu.docGone}</p>
              <blockquote dir="auto" className="border-s-2 border-blue ps-3 text-ink">{c.quote}</blockquote>
            </>
          )}
          {doc && page.map((p) => (
            <p key={p.id} dir="auto" className={p.id === c.chunkId ? 'rounded-xl border-s-4 border-blue bg-blue-pale p-3 text-ink' : 'text-muted'}>{p.text}</p>
          ))}
        </div>
      </aside>
    </div>
  );
}

/** The tutor's small mark beside each answer. */
function TutorAvatar() {
  return (
    <span aria-hidden className="tone-violet mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl text-white shadow-md">
      <Sparkles size={15} />
    </span>
  );
}

/** A glowing orb with two moons, for the empty conversation. */
function TutorOrb() {
  return (
    <div aria-hidden className="relative mx-auto grid size-24 place-items-center">
      <span className="absolute inset-0 rounded-full bg-white/20 blur-xl" />
      <span className="app-float relative grid size-16 place-items-center rounded-3xl bg-white/15 text-white shadow-lg ring-1 ring-white/30">
        <Sparkles size={28} />
      </span>
      <span className="orbit absolute left-1/2 top-1/2 -ml-1.5 -mt-1.5 size-3 rounded-full bg-gold shadow" style={cssVars({ '--r': '48px', '--t': '7s' })} />
      <span className="orbit absolute left-1/2 top-1/2 -ml-1 -mt-1 size-2 rounded-full bg-blue" style={cssVars({ '--r': '40px', '--t': '11s' })} />
      <Star className="sparkle absolute -end-3 top-1 size-3.5 text-gold" style={cssVars({ '--t': '2.6s' })} />
    </div>
  );
}
