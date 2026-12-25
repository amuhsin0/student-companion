'use client';

import { AlarmClock, ArrowLeft, Bell, ChevronDown, CloudDownload, GraduationCap, Languages, LayoutGrid, Lock, Settings, ShieldCheck, Sparkles, SunMoon, Target, type IconType } from '@/components/icons';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FocusBox } from '@/components/focus-box';
import { useI18n } from '@/components/i18n-provider';
import { LanguageCards } from '@/components/language-switcher';
import { MyFace } from '@/components/my-face';
import { NotificationSettings } from '@/components/notification-settings';
import { AccentPicker, BackdropPicker, LookNow, TextSizePicker, ThemeToggle } from '@/components/theme-toggle';
import { EmptyState, IconTile, LoadingBlock, PageHeader, PanelHead, cssVars, type Tone } from '@/components/ui';
import { WidgetCard } from '@/components/widget-card';
import { useSynced } from '@/lib/changes';
import { TUTOR_ON } from '@/lib/features';
import { useFound } from '@/lib/find';
import { getMe } from '@/lib/me';
import { boxHref, boxOf, isBox, type BoxId } from '@/lib/settings-boxes';
import { About } from './about';
import { AiBudgetCard } from './ai-budget';
import { BackupCard } from './backup';
import { DeleteAccount, ResetTwoStep } from './danger';
import { EmailCard } from './email';
import { KeepAllCard } from './keep-all';
import { Profile, yearLine, type Me } from './profile';
import { SignIn } from './sign-in';
import { Studies } from './studies';
import { StorageCard } from './storage';
import { TwoStep } from './two-step';

/** Each box's own colour and sign. Profile is the wide one on top. */
const LOOK: Record<BoxId, { icon: IconType; tone: Tone | 'teal' }> = {
  profile: { icon: GraduationCap, tone: 'navy' },
  security: { icon: ShieldCheck, tone: 'emerald' },
  notifications: { icon: Bell, tone: 'rose' },
  look: { icon: SunMoon, tone: 'sun' },
  language: { icon: Languages, tone: 'blue' },
  alarm: { icon: AlarmClock, tone: 'amber' },
  widgets: { icon: LayoutGrid, tone: 'violet' },
  data: { icon: CloudDownload, tone: 'teal' },
  about: { icon: Sparkles, tone: 'slate' },
};
const TILES = ['security', 'notifications', 'look', 'language', 'alarm', 'widgets', 'data', 'about'] as const satisfies BoxId[];

export default function SettingsPage() {
  return <Suspense><SettingsBoxes /></Suspense>;
}

function SettingsBoxes() {
  const { t } = useI18n();
  const ts = t.settings;
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [restored, setRestored] = useState(0);
  const load = useCallback((fresh = false) => getMe<Me>(fresh).then(setMe).catch(() => setMe(null)), []);
  useSynced(() => void load());
  useEffect(() => { void load(); }, [load]);

  // Which box is open is in the address, so that the phone's back button closes it.
  const asked = useSearchParams().get('box');
  const box = isBox(asked) ? asked : null;
  const from = useRef<{ x: string; y: string } | null>(null);
  const came = useRef(false);
  const open = (id: BoxId, tile?: HTMLElement) => {
    const at = tile?.getBoundingClientRect();
    from.current = at ? { x: `${Math.round(((at.left + at.width / 2) / window.innerWidth) * 100)}%`, y: `${Math.round(at.top + at.height / 2 - 80)}px` } : null;
    came.current = true;
    window.history.pushState(null, '', boxHref(id));
  };
  const close = () => {
    from.current = null;
    if (came.current) window.history.back();
    else window.history.replaceState(null, '', '/settings');
    came.current = false;
  };
  // Links from before there were boxes.
  useEffect(() => { if (window.location.hash === '#two-step') window.history.replaceState(null, '', boxHref('security')); }, []);
  useEffect(() => { if (box) window.scrollTo(0, 0); }, [box]);
  // What the search found is in a box: that one opens, and the card in it is lit up (lib/find.ts).
  useFound('settings', true, (target) => {
    const inside = target.page === 'settings' && boxOf(target.thing);
    if (!inside) return false;
    if (inside !== box) window.history.replaceState(null, '', boxHref(inside));
  });

  if (!me) {
    return (
      <>
        <PageHeader icon={Settings} tone="slate" title={t.nav.items.settings.label} subtitle={ts.subtitle} />
        {me === undefined ? <LoadingBlock label={ts.loading} rows={4} /> : (
          <EmptyState
            title={ts.loadFailedTitle}
            body={ts.loadFailedBody}
            action={<button onClick={() => { setMe(undefined); void load(true); }} className="btn-primary">{t.common.tryAgain}</button>}
          />
        )}
      </>
    );
  }

  if (!box) {
    return (
      <>
        <PageHeader icon={Settings} tone="slate" title={t.nav.items.settings.label} subtitle={ts.subtitle} />
        <ProfileTile me={me} onOpen={(e) => open('profile', e)} />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 [&>*]:min-w-0">
          {TILES.map((id) => <Tile key={id} id={id} onOpen={(e) => open(id, e)} />)}
        </div>
      </>
    );
  }

  const uni = me.memberships[0]?.university.id;
  const saved = () => load(true);
  const inside: Record<BoxId, ReactNode> = {
    profile: (
      <>
        <Profile me={me} onSaved={saved} />
        <Studies me={me} space={me.memberships.find((m) => m.university.kind === 'personal')?.university.id ?? null} version={restored} onSaved={saved} />
        {me.memberships.some((m) => m.university.kind === 'university') && <Spaces me={me} />}
      </>
    ),
    security: (
      <>
        <SignIn me={me} />
        <TwoStep isAdmin={me.memberships.some((m) => m.university.kind === 'university' && m.role.endsWith('ADMIN'))} />
        {me.user.isPlatformOwner && <ResetTwoStep />}
        <DeleteAccount email={me.user.email} hasPersonalSpace={me.memberships.some((m) => m.university.kind === 'personal')} />
      </>
    ),
    notifications: (
      <>
        {uni && <NotificationSettings uni={uni} />}
        {me.emailAvailable && <EmailCard email={me.user.email} on={me.user.emailDigest} />}
      </>
    ),
    look: <Appearance />,
    language: <Card thing="set-language" icon={Languages} tone="blue" title={t.language.label} hint={t.language.hint}><LanguageCards /></Card>,
    alarm: uni && <FocusBox uni={uni} />,
    widgets: <WidgetCard />,
    data: (
      <>
        {uni && <StorageCard uni={uni} />}
        {uni && <KeepAllCard uni={uni} />}
        {uni && <BackupCard uni={uni} email={me.user.email} onRestored={() => { setRestored((n) => n + 1); void load(true); }} />}
        {TUTOR_ON && me.memberships.filter((m) => m.university.kind === 'university' && m.role === 'UNIVERSITY_ADMIN').map((m) => <AiBudgetCard key={m.university.id} uni={m.university.id} name={m.university.name} />)}
      </>
    ),
    about: <About />,
  };
  const look = LOOK[box];
  return (
    <div key={box} className="box-open" style={from.current ? cssVars({ '--x': from.current.x, '--y': from.current.y }) : undefined}>
      <header className="mb-5 flex items-center gap-3">
        <button type="button" onClick={close} aria-label={ts.all} title={ts.all} className="grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-surface-solid text-ink transition-colors hover:border-blue/40 active:scale-95">
          <ArrowLeft size={22} aria-hidden className="rtl:-scale-x-100" />
        </button>
        <IconTile icon={look.icon} tone={look.tone as Tone} />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-extrabold leading-tight tracking-tight text-ink sm:text-2xl">{ts.boxes[box].title}</h1>
          <p className="text-xs font-medium text-muted sm:text-sm">{ts.boxes[box].line}</p>
        </div>
      </header>
      <div className={`grid items-start gap-5 [&>*]:min-w-0 ${ONE.has(box) ? 'max-w-3xl' : 'lg:grid-cols-2'}`}>{inside[box]}</div>
    </div>
  );
}
/** Boxes with a single card in them keep it at a width that is good to read. */
const ONE = new Set<BoxId>(['look', 'language', 'alarm', 'about', 'widgets']);

/** One box: a block of its own colour that opens. */
function Tile({ id, onOpen }: { id: (typeof TILES)[number]; onOpen: (el: HTMLElement) => void }) {
  const { t } = useI18n();
  const { icon: Icon, tone } = LOOK[id];
  const { title, line } = t.settings.boxes[id];
  return (
    <button type="button" onClick={(e) => onOpen(e.currentTarget)} className={`tone-${tone} color-block sheen app-lift group flex min-h-[9.25rem] flex-col p-4 text-start sm:p-5`}>
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
        <Icon size={112} className="block-mark absolute -bottom-6 -end-5" />
      </span>
      <span aria-hidden className="block-icon grid size-12 place-items-center rounded-2xl"><Icon size={28} /></span>
      <span className="mt-auto pt-3 text-md font-extrabold leading-tight">{title}</span>
      <span className="mt-1 text-xs font-semibold leading-snug">{line}</span>
    </button>
  );
}

/** The person: the wide box on top, with their photo, and where and what they study. */
function ProfileTile({ me, onOpen }: { me: Me; onOpen: (el: HTMLElement) => void }) {
  const { t, parts } = useI18n();
  const ts = t.settings;
  const { user } = me;
  const facts = parts([user.school, user.college, yearLine(ts, user.studyYear)]);
  return (
    <button type="button" onClick={(e) => onOpen(e.currentTarget)} className="brand-panel brand-card sheen app-lift group relative mb-3 flex w-full items-center gap-4 overflow-hidden rounded-[28px] p-5 text-start sm:mb-4 sm:gap-5 sm:p-7">
      <span aria-hidden className="pointer-events-none absolute -end-10 -top-16 size-56 rounded-full bg-white/5 blur-2xl" />
      <MyFace name={user.displayName || user.email} className="glass-btn size-18 rounded-[24px] text-3xl font-extrabold sm:size-22" />
      <span className="relative min-w-0 flex-1 text-white">
        <span className="block text-xs font-bold">{ts.boxes.profile.title}</span>
        <span dir="auto" className="block truncate text-2xl font-extrabold leading-tight">{user.displayName || ts.noName}</span>
        <span dir="auto" className="block truncate text-sm">{user.email}</span>
        <span className="mt-1.5 block text-xs font-semibold leading-snug">{facts || ts.boxes.profile.line}</span>
        {user.goal && <span className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-xl glass-btn px-2.5 py-1 text-xs font-bold"><Target size={16} aria-hidden /><bdi className="truncate">{user.goal}</bdi></span>}
      </span>
      <ArrowLeft size={22} aria-hidden className="arrow-nudge relative shrink-0 -scale-x-100 text-white rtl:scale-x-100" />
    </button>
  );
}

function Card({ thing, icon, tone, title, hint, children }: { thing: string; icon: IconType; tone?: Tone; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <PanelHead thing={thing} icon={icon} tone={tone} title={title} hint={hint} className="px-5 pt-5" />
      <div className="px-5 pb-5 pt-4">{children}</div>
    </section>
  );
}

const PARTS = ['accent', 'background', 'textSize'] as const;
type Part = (typeof PARTS)[number];

/** Light and dark, and a small box for each of the rest: it shows the choice, and opens its colours or sizes. One at a time. */
function Appearance() {
  const { t } = useI18n();
  const [shown, setShown] = useState<Part | null>(null);
  useFound('look', true, (target) => {
    const part = PARTS.find((x) => target.thing === `set-${x}`);
    if (!part) return false;
    setShown(part);
  });
  return (
    <Card thing="set-theme" icon={SunMoon} tone="sun" title={t.theme.label} hint={t.settings.appearanceHint}>
      <ThemeToggle wide />
      <div className="mt-4 grid gap-2.5">
        {PARTS.map((x) => {
          const on = shown === x;
          return (
            <section key={x} data-thing={`set-${x}`} className={`rounded-3xl border transition-colors ${on ? 'border-blue/40 bg-blue-pale' : 'border-line bg-bg-subtle'}`}>
              <button type="button" aria-expanded={on} aria-controls={`look-${x}`} onClick={() => setShown(on ? null : x)} className="flex w-full items-center gap-3.5 rounded-3xl p-3.5 active:scale-[0.99]">
                <LookNow of={x} />
                <ChevronDown size={22} aria-hidden className={`shrink-0 text-muted transition-transform duration-300 ${on ? 'rotate-180' : ''}`} />
              </button>
              <div id={`look-${x}`} inert={!on} className={`grid transition-[grid-template-rows] duration-300 ease-out ${on ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                <div className="min-h-0 overflow-hidden">
                  <div className="px-3.5 pb-4">
                    <p className="mb-3 text-sm text-muted">{t.theme[`${x}Hint`]}</p>
                    {x === 'accent' ? <AccentPicker /> : x === 'background' ? <BackdropPicker /> : <TextSizePicker />}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-muted">{t.settings.motionNote}</p>
    </Card>
  );
}

function Spaces({ me }: { me: Me }) {
  const { t, fill } = useI18n();
  const ts = t.settings;
  return (
    <Card thing="set-spaces" icon={GraduationCap} tone="emerald" title={ts.spaces} hint={ts.spacesHint}>
      <ul className="space-y-3">
        {me.memberships.map((m) => (
          <li key={m.university.id + m.role} className="flex items-start gap-3 text-sm">
            <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-xl ${m.university.kind === 'personal' ? 'bg-ai/10 text-ai' : 'bg-success/10 text-success'}`}>{m.university.kind === 'personal' ? <Lock size={18} /> : <GraduationCap size={18} />}</span>
            <div>
              <p dir="auto" className="font-medium text-ink">{m.university.kind === 'personal' ? ts.personalName : m.university.name}</p>
              <p className="text-xs text-muted">{m.university.kind === 'personal' ? ts.personalAbout : fill(ts.universityRole, { role: ts.roles[m.role] ?? m.role })}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
