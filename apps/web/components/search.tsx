'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useAlarms } from '@/lib/alarm';
import { api } from '@/lib/auth';
import { useSynced } from '@/lib/changes';
import { find, FoundLight } from '@/lib/find';
import { openAlarms, openFocus } from '@/lib/focus';
import { getMe } from '@/lib/me';
import { NAV } from '@/lib/nav';
import { useOffline } from '@/lib/network';
import { useWaiting } from '@/lib/offline-store';
import { appEntries, entriesOf, glimpse, GROUPS, marked, search, wordsOf, type Entry, type Group, type Has, type SearchIndex } from '@/lib/search';
import { rememberPlace } from '@/lib/signed-in';
import { closeSearch, forgetSearches, openSearch, rememberSearch, searchesOf, useSearchOpen } from '@/lib/search-state';
import { documentsApi, type SearchHit } from '@/lib/tutor';
import { useAuth } from './auth-provider';
import { useI18n } from './i18n-provider';
import { ChevronRight, CloudOff, CornerDownLeft, History, LoaderCircle, Search as SearchIcon, X } from './icons';
import { GROUP_LOOK, RESULT_LOOK } from './search-icons';

interface Account { uni: string | null; has: Has }
interface Me {
  user: { isPlatformOwner?: boolean };
  emailAvailable?: boolean;
  memberships: { university: { id: string; kind?: string } }[];
}

/** The last list read, to show at once when the search is opened again, while a new one is on its way. */
let last: { user: string; uni: string; index: SearchIndex } | null = null;

/** Reads whose account it is and the list. The service worker keeps both, for a search without the internet. */
async function readList(user: string): Promise<{ account: Account; index: SearchIndex | null }> {
  const me = await getMe<Me>();
  const uni = me.memberships[0]?.university.id ?? null;
  const account = { uni, has: { phone: false, email: !!me.emailAvailable, spaces: me.memberships.some((m) => m.university.kind === 'university'), owner: !!me.user.isPlatformOwner } };
  if (!uni) return { account, index: null };
  const index = await api<SearchIndex>('/search', { universityId: uni });
  last = { user, uni, index };
  return { account, index };
}

/** Everything the person has, read when the search opens (from what this device saved, without the internet). */
function useEverything(on: boolean) {
  const { user } = useAuth();
  const i18n = useI18n();
  const { phone } = useAlarms();
  const offline = useOffline();
  const outbox = useWaiting(user.id).list;
  const [account, setAccount] = useState<Account | null>(null);
  const [index, setIndex] = useState<SearchIndex | null>(() => (last?.user === user.id ? last.index : null));
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useSynced(() => setAgain((n) => n + 1));

  useEffect(() => {
    if (!on) return;
    let old = false;
    readList(user.id).then(({ account: whose, index: got }) => {
      if (old) return;
      setAccount(whose);
      if (got) setIndex(got);
      setFailed(false);
    }, () => { if (!old) setFailed(true); });
    return () => { old = true; };
    // Back on the internet: what was only on this device is read anew.
  }, [on, again, offline, user.id]);

  const waiting = outbox.map((w) => w.id + w.title + w.folderId).join();
  const mine = useMemo(() => (on && index ? entriesOf(index, outbox, i18n) : []), [on, index, waiting, i18n]); // eslint-disable-line react-hooks/exhaustive-deps
  const app = useMemo(() => appEntries(i18n, { ...(account?.has ?? { email: false, spaces: false, owner: false }), phone: !!phone }), [i18n, account, phone]);
  const all = useMemo(() => [...mine, ...app], [mine, app]);
  return { all, uni: account?.uni ?? null, loading: !index && !failed && account?.uni !== null, failed: failed && !index, retry: () => { setFailed(false); setAgain((n) => n + 1); } };
}

/** Words inside the course materials, which only the server has: asked once the person stops typing. */
function useInside(uni: string | null, q: string, on: boolean) {
  const offline = useOffline();
  const [got, setGot] = useState<{ q: string; hits: SearchHit[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const text = q.trim();
  const ask = on && !!uni && !offline && text.length >= 3;
  useEffect(() => {
    if (!ask) return setBusy(false);
    let old = false;
    setBusy(true);
    const timer = window.setTimeout(() => {
      documentsApi(uni!).search(text.slice(0, 200)).then((hits) => { if (!old) setGot({ q: text, hits }); }, () => { if (!old) setGot({ q: text, hits: [] }); }).finally(() => { if (!old) setBusy(false); });
    }, 450);
    return () => { old = true; window.clearTimeout(timer); };
  }, [ask, uni, text]);
  return { hits: ask && got?.q === text ? got.hits : [], busy };
}

/** The search button of the phone's top bar. */
export function SearchButton({ className }: { className: string }) {
  const { t } = useI18n();
  return <button type="button" onClick={openSearch} aria-haspopup="dialog" aria-label={t.search.title} className={className}><SearchIcon size={25} aria-hidden /></button>;
}

/**
 * Finds everything: the person's courses, files, notes and all else they have, words inside their course materials, the app's
 * screens and every setting. Opens from the bars at the top or with Ctrl K (⌘K), fills a phone's screen, and takes the person
 * to what they choose, lit up where it is (lib/find.ts).
 */
export function SearchPanel() {
  const { t } = useI18n();
  const open = useSearchOpen();
  const path = usePathname();
  const { user } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  // Read soon after the app opens, so that the search answers at once, and without the internet too.
  useEffect(() => {
    const id = window.setTimeout(() => void readList(user.id).catch(() => {}), 4000);
    return () => window.clearTimeout(id);
  }, [user.id]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (dialog.current?.open) closeSearch();
      else openSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    const d = dialog.current;
    if (open && !d?.open) d?.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  useEffect(() => closeSearch, [path]);
  return (
    <>
      <FoundLight />
      <dialog
        ref={dialog}
        aria-label={t.search.title}
        onClose={closeSearch}
        onClick={(e) => e.target === dialog.current && closeSearch()}
        className="search-panel glass-float sheet-up max-h-none max-w-none flex-col overflow-hidden p-0 text-ink open:flex"
      >
        {open && <Panel />}
      </dialog>
    </>
  );
}

const MOST = 4;
const STEP = 60;
type Shown = Entry & { snippet?: string | null };
interface Section { id: Group | 'inside'; title: string; rows: Shown[]; total: number }

function Panel() {
  const i18n = useI18n();
  const { t, fill, plural, num } = i18n;
  const s = t.search;
  const { user } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const offline = useOffline();
  const { all, uni, loading, failed, retry } = useEverything(true);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<Group | null>(null);
  const [most, setMost] = useState(STEP);
  const [at, setAt] = useState(0);
  const [recent, setRecent] = useState(() => searchesOf(user.id));
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const asked = useDeferredValue(q);
  const typed = useMemo(() => wordsOf(asked), [asked]);
  const searching = typed.length > 0;

  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  useEffect(() => { setAt(0); setMost(STEP); list.current?.scrollTo({ top: 0 }); }, [asked, only]);

  const found = useMemo(() => search(all, asked), [all, asked]);
  const inside = useInside(uni, asked, searching && (only === null || only === 'files'));
  const courseName = useMemo(() => new Map(all.flatMap((e) => (e.group === 'courses' && e.open.do === 'go' && e.open.target.course ? [[e.open.target.course, e.title] as const] : []))), [all]);

  const counts = useMemo(() => {
    const n = new Map<Group, number>();
    for (const e of searching ? found.hits.map((h) => h.entry) : all) n.set(e.group, (n.get(e.group) ?? 0) + 1);
    return n;
  }, [all, found, searching]);

  const sections = useMemo<Section[]>(() => {
    if (!searching && !only) return [];
    const by = new Map<Group, Shown[]>();
    for (const e of searching ? found.hits.map((h) => h.entry) : all) {
      if (only && e.group !== only) continue;
      const rows = by.get(e.group);
      if (rows) rows.push(e);
      else by.set(e.group, [e]);
    }
    // The kind with the best fit first (they come in that order).
    const few = by.size > 1;
    const out: Section[] = [...by].map(([id, rows]) => ({ id, title: s.groups[id], rows: rows.slice(0, few ? MOST : most), total: rows.length }));
    if (inside.hits.length) {
      const rows = inside.hits.map((h): Shown => ({
        key: `inside-${h.chunkId}`, group: 'files', icon: 'doc', title: h.title, under: i18n.parts([courseName.get(h.courseId), fill(s.page, { n: h.page })]), text: h.text,
        open: { do: 'go', target: { page: 'courses', course: h.courseId, item: `d${h.documentId}`, at: h.page, thing: `file-d${h.documentId}` } },
      }));
      out.push({ id: 'inside', title: s.inside, rows: rows.slice(0, few || !only ? MOST : most), total: rows.length });
    }
    return out;
  }, [searching, only, found, all, most, inside.hits, courseName, s, fill, i18n]);

  const rows = sections.flatMap((x) => x.rows);
  const active = rows[at];

  const go = useCallback((e: Entry) => {
    if (q.trim().length > 1) rememberSearch(user.id, q);
    closeSearch();
    const to = e.open;
    switch (to.do) {
      case 'alarm': return openAlarms();
      case 'timer': return openFocus();
      case 'go': find(to.target); break;
    }
    const href = to.do === 'page' ? to.href : `/${to.target.page}`;
    if (path === href) return;
    if (href === '/privacy' || href === '/terms') rememberPlace();
    router.push(href);
  }, [q, user.id, path, router]);

  const move = (to: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, to));
    setAt(next);
    if (rows[next]) document.getElementById(`found-${rows[next].key}`)?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // Letters still being put together (Arabic or another keyboard's own suggestions) are not a choice yet.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); move(at + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(at - 1); }
    else if (e.key === 'Enter' && active) { e.preventDefault(); document.getElementById(`found-${active.key}`)?.click(); }
    else if (e.key === 'Escape' && q) { e.preventDefault(); setQ(''); }
  };

  const filters = GROUPS.filter((g) => (counts.get(g) ?? 0) > 0);
  // A filter with nothing left in it goes by itself.
  const empty = searching && !rows.length && !inside.busy;
  useEffect(() => { if (only && searching && !counts.get(only)) setOnly(null); }, [only, searching, counts]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <div className="flex items-center gap-2 px-3 pt-3 sm:px-4 sm:pt-4">
        <label className="search-box flex h-13 min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-bg-subtle ps-3.5 pe-1.5 ring-1 ring-line">
          <SearchIcon size={23} aria-hidden className="shrink-0 text-blue" />
          <input
            ref={input}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            dir={q ? 'auto' : undefined}
            maxLength={100}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={s.placeholder}
            aria-label={s.title}
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls="found-list"
            aria-activedescendant={active ? `found-${active.key}` : undefined}
            className="h-full min-w-0 flex-1 bg-transparent text-[17px] font-semibold text-ink placeholder:font-medium placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          />
          {q && (
            <button type="button" onClick={() => { setQ(''); input.current?.focus(); }} aria-label={s.empty} className="app-pop grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface-solid hover:text-ink">
              <X size={19} aria-hidden />
            </button>
          )}
        </label>
        <button type="button" onClick={closeSearch} className="shrink-0 rounded-xl px-2.5 py-2 text-sm font-bold text-blue hover:bg-bg-subtle">{t.nav.closeSearch}</button>
      </div>

      {(searching || only) && filters.length > 0 && (
        <div role="group" aria-label={s.filters} className="fade-in no-bar flex shrink-0 gap-2 overflow-x-auto px-3 pb-1 pt-3 sm:px-4">
          <Filter on={only === null} onClick={() => setOnly(null)}>{s.all}</Filter>
          {filters.map((g) => {
            const { icon: Icon, tone } = GROUP_LOOK[g];
            return (
              <Filter key={g} on={only === g} tone={tone} onClick={() => setOnly(only === g ? null : g)}>
                <Icon size={17} aria-hidden />{s.groups[g]}<span className="tabular-nums opacity-80">{num(counts.get(g)!)}</span>
              </Filter>
            );
          })}
        </div>
      )}

      {/* Looking through the results by touch puts the phone's keyboard away. */}
      <div ref={list} onTouchMove={() => input.current?.blur()} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2 sm:px-4">
        {offline && <p className="mb-1 mt-1 flex items-center gap-2 px-1 text-xs font-medium text-muted"><CloudOff size={16} aria-hidden className="shrink-0" />{s.offline}</p>}
        {failed && <p role="alert" className="mx-1 my-2 text-sm text-muted">{s.failed} <button type="button" onClick={retry} className="font-bold text-blue underline underline-offset-2">{t.common.tryAgain}</button></p>}
        <p role="status" className="sr-only">{searching ? (rows.length ? plural(s.results, found.hits.length + inside.hits.length) : empty ? fill(s.none, { q: q.trim() }) : '') : ''}</p>

        {!searching && !only ? (
          <Start
            all={all} counts={counts} loading={loading} recent={recent}
            onRecent={(r) => { setQ(r); input.current?.focus(); }} onForget={() => { forgetSearches(); setRecent([]); }} onGroup={setOnly} onOpen={go}
          />
        ) : empty && !loading ? (
          <Nothing title={fill(s.none, { q: q.trim() })} hint={s.noneHint} />
        ) : (
          <>
            {found.close && searching && <p className="fade-in mx-1 mb-1 mt-2 text-sm text-muted">{fill(s.close, { q: q.trim() })}</p>}
            <div id="found-list" role="listbox" aria-label={s.title}>
              {sections.map((x) => (
                <section key={x.id} role="group" aria-label={x.title} className="pb-2 pt-2">
                  <div className="flex items-center justify-between gap-3 px-1 pb-1.5">
                    <h3 className="text-xs font-bold text-muted">{x.title} <span className="tabular-nums opacity-80">{num(x.total)}</span></h3>
                    {x.id !== 'inside' && !only && x.total > x.rows.length && (
                      <button type="button" onClick={() => setOnly(x.id as Group)} className="inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-xs font-bold text-blue hover:bg-bg-subtle">
                        {s.showAll}<ChevronRight size={15} aria-hidden className="rtl:-scale-x-100" />
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {x.rows.map((e, i) => <Row key={e.key} e={e} typed={typed} on={e === active} delay={i} onPoint={() => setAt(rows.indexOf(e))} onOpen={() => go(e)} />)}
                  </div>
                </section>
              ))}
            </div>
            {only && (counts.get(only) ?? 0) > most && <button type="button" onClick={() => setMost(most + STEP)} className="btn-ghost mx-auto mt-2 flex">{s.more}</button>}
            {(inside.busy || (loading && !rows.length)) && <p className="flex items-center gap-2 px-1 py-3 text-sm text-muted"><LoaderCircle size={18} aria-hidden className="animate-spin" />{loading ? t.common.loading : s.insideBusy}</p>}
          </>
        )}
      </div>
    </div>
  );
}

function Filter({ on, tone = 'navy', onClick, children }: { on: boolean; tone?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-bold transition-[background-color,color,scale] active:scale-95 ${on ? `tone-${tone} on-tone tone-shadow` : 'bg-surface-solid text-ink ring-1 ring-line hover:bg-bg-subtle'}`}>
      {children}
    </button>
  );
}

/** Text with what was typed standing out in it. */
function Marked({ text, typed }: { text: string; typed: string[] }) {
  const cut = typed.length ? marked(text, typed) : [text];
  return <>{cut.map((x, i) => (i % 2 ? <mark key={i} className="found-word">{x}</mark> : x))}</>;
}

function Row({ e, typed, on, delay, onPoint, onOpen }: { e: Shown; typed: string[]; on: boolean; delay: number; onPoint: () => void; onOpen: () => void }) {
  const look = RESULT_LOOK[e.icon];
  const Icon = look.icon;
  // What is typed may only be in what it holds: that part of it is shown.
  const snippet = typed.length && marked(e.title, typed).length < 2 ? glimpse(e.text, typed) : null;
  return (
    <button
      type="button" id={`found-${e.key}`} role="option" aria-selected={on} tabIndex={-1} onMouseMove={onPoint} onClick={onOpen}
      style={{ animationDelay: `${Math.min(delay, 8) * 28}ms` }}
      className={`msg-in flex w-full items-center gap-3 rounded-2xl p-2.5 text-start outline-none transition-colors active:bg-blue-pale ${on ? 'md:bg-blue-pale md:ring-1 md:ring-blue/25' : ''} bg-surface-solid/60 ring-1 ring-line/70`}
    >
      <span aria-hidden className={`tone-${e.color ?? look.tone} on-tone tone-shadow grid size-11 shrink-0 place-items-center rounded-[15px]`}><Icon size={24} /></span>
      <span className="min-w-0 flex-1">
        <span dir="auto" className="line-clamp-2 break-words text-[15px] font-bold leading-snug text-ink"><Marked text={e.title} typed={typed} /></span>
        {snippet && <span dir="auto" className="mt-0.5 line-clamp-2 break-words text-sm text-ink/85"><Marked text={snippet} typed={typed} /></span>}
        {e.under && <span className="mt-0.5 block truncate text-xs text-muted"><Marked text={e.under} typed={typed} /></span>}
      </span>
      <CornerDownLeft size={18} aria-hidden className={`shrink-0 text-blue transition-opacity rtl:-scale-x-100 max-md:hidden ${on ? '' : 'opacity-0'}`} />
    </button>
  );
}

/** Before anything is typed: what was searched for last, the app's screens, and everything there is to look through. */
function Start({ all, counts, loading, recent, onRecent, onForget, onGroup, onOpen }: {
  all: Entry[]; counts: Map<Group, number>; loading: boolean; recent: string[];
  onRecent: (q: string) => void; onForget: () => void; onGroup: (g: Group) => void; onOpen: (e: Entry) => void;
}) {
  const { t, num } = useI18n();
  const s = t.search;
  const places = [...NAV.map((i) => `page-${i.slug}`), 'tool-timer', 'tool-alarm'].flatMap((k) => all.find((e) => e.key === k) ?? []).filter((e) => e.key !== 'page-notifications').slice(0, 8);
  const groups = GROUPS.filter((g) => g !== 'places' && (counts.get(g) ?? 0) > 0);
  return (
    <div className="space-y-5 pb-2 pt-3">
      {recent.length > 0 && (
        <section aria-label={s.recent}>
          <div className="flex items-center justify-between px-1 pb-2">
            <h3 className="text-xs font-bold text-muted">{s.recent}</h3>
            <button type="button" onClick={onForget} className="rounded-lg px-1.5 py-0.5 text-xs font-bold text-blue hover:bg-bg-subtle">{s.forget}</button>
          </div>
          <div className="flex flex-wrap gap-2">
            {recent.map((r) => (
              <button key={r} type="button" onClick={() => onRecent(r)} className="inline-flex h-10 max-w-full items-center gap-1.5 rounded-full bg-surface-solid px-3.5 text-sm font-semibold text-ink ring-1 ring-line hover:bg-bg-subtle">
                <History size={16} aria-hidden className="shrink-0 text-muted" /><bdi className="truncate">{r}</bdi>
              </button>
            ))}
          </div>
        </section>
      )}
      <section aria-label={s.look}>
        <h3 className="px-1 pb-2 text-xs font-bold text-muted">{s.look}</h3>
        <div className="flex flex-wrap gap-2.5">
          {groups.map((g, i) => {
            const { icon: Icon, tone } = GROUP_LOOK[g];
            return (
              <button key={g} type="button" onClick={() => onGroup(g)} style={{ animationDelay: `${i * 32}ms` }}
                className={`search-block msg-in tone-${tone} on-tone tone-shadow relative flex h-[5.25rem] min-w-[45%] flex-1 flex-col justify-between overflow-hidden rounded-[20px] p-3 text-start transition-transform active:scale-[0.97] sm:min-w-[31%] md:hover:-translate-y-0.5`}>
                <Icon size={62} aria-hidden className="block-mark absolute -bottom-3 -end-2 opacity-25" />
                <span className="relative text-lg font-extrabold leading-none tabular-nums">{num(counts.get(g)!)}</span>
                <span className="relative text-sm font-bold leading-tight">{s.groups[g]}</span>
              </button>
            );
          })}
          {loading && [0, 1, 2, 3].map((n) => <span key={n} className="skeleton h-[5.25rem] min-w-[45%] flex-1 rounded-[20px] sm:min-w-[31%]" />)}
        </div>
      </section>
      <section aria-label={s.go}>
        <h3 className="px-1 pb-2 text-xs font-bold text-muted">{s.go}</h3>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(5.2rem,1fr))] gap-2">
          {places.map((e) => {
            const { icon: Icon, tone } = RESULT_LOOK[e.icon];
            return (
              <button key={e.key} type="button" onClick={() => onOpen(e)} className="group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl px-1 py-2 text-center hover:bg-bg-subtle">
                <span aria-hidden className={`tone-${tone} on-tone tone-shadow grid size-12 place-items-center rounded-2xl transition-transform group-active:scale-90`}><Icon size={26} /></span>
                <span className="line-clamp-2 w-full break-words text-xs font-semibold leading-tight text-ink">{e.icon.startsWith('page-') ? t.nav.items[e.icon.slice(5) as 'dashboard'].short : e.title}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/** Nothing found: a magnifying glass goes on looking over some papers. */
function Nothing({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="fade-in flex flex-col items-center px-6 py-10 text-center">
      <svg viewBox="0 0 200 120" aria-hidden className="search-none h-32 w-52">
        <rect x="26" y="34" width="44" height="58" rx="10" fill="#2d6bf6" transform="rotate(-8 48 63)" />
        <rect x="78" y="26" width="46" height="62" rx="10" fill="#ffc531" />
        <rect x="132" y="34" width="44" height="58" rx="10" fill="#9146f4" transform="rotate(8 154 63)" />
        <g stroke="#fff" strokeOpacity="0.75" strokeWidth="4" strokeLinecap="round">
          <path d="M38 54l20-3M39 64l22-3M41 74l14-2M144 51l20 3M142 61l22 3M141 71l14 2" />
          <path d="M88 44h26M88 55h26M88 66h16" stroke="#2b1700" strokeOpacity="0.4" />
        </g>
        <g className="search-glass">
          <path d="M112 76l18 20" stroke="#0f1b45" strokeWidth="10" strokeLinecap="round" />
          <circle cx="98" cy="60" r="21" fill="#dbe8ff" fillOpacity="0.82" stroke="#0f1b45" strokeWidth="7" />
          <path className="search-eye" d="M90 60h.01M106 60h.01" stroke="#0f1b45" strokeWidth="6" strokeLinecap="round" />
          <path d="M84 52a16 16 0 0 1 8-8" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" />
        </g>
      </svg>
      <p className="mt-4 text-base font-bold text-ink"><bdi>{title}</bdi></p>
      <p className="mt-1 text-sm text-muted">{hint}</p>
    </div>
  );
}
