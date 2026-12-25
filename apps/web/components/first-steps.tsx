'use client';

import Link from 'next/link';
import { find } from '@/lib/find';
import { openFocus } from '@/lib/focus';
import { ArrowRight, Check, Exam, GraduationCap, Sparkles, Timer, type IconType } from './icons';
import { useI18n } from './i18n-provider';
import { Panel, type Tone } from './ui';

/** What a student who has only just begun does first. Each step opens where it is done, and is ticked once it is. */
export function FirstSteps({ course, exam, className = '' }: { /** The course to add the first exam to. */ course?: string; exam: boolean; className?: string }) {
  const { t } = useI18n();
  const d0 = t.dashboard;
  const steps: { done: boolean; icon: IconType; tone: Tone; title: string; about: string; go: string | (() => void); first?: () => void }[] = [
    { done: !!course, icon: GraduationCap, tone: 'emerald', title: d0.stepCourse, about: d0.stepCourseAbout, go: '/courses?new' },
    { done: exam, icon: Exam, tone: 'rose', title: d0.stepExam, about: d0.stepExamAbout, go: course ? '/courses' : '/courses?new', first: course ? () => find({ page: 'courses', course, thing: 'exams' }) : undefined },
    { done: false, icon: Timer, tone: 'blue', title: d0.stepStudy, about: d0.stepStudyAbout, go: () => openFocus() },
  ];
  const now = steps.findIndex((s) => !s.done);
  return (
    <Panel icon={Sparkles} tone="violet" title={d0.firstSteps} aside={<span dir="ltr">{`${steps.filter((s) => s.done).length} / ${steps.length}`}</span>} className={className}>
      <ol className="space-y-2.5">
        {steps.map((s, i) => {
          const look = `msg-in flex w-full items-center gap-3 rounded-2xl border p-2.5 text-start transition-colors ${i === now ? 'border-blue/50 bg-blue-pale' : 'border-line bg-bg-subtle hover:border-blue/40'}`;
          const inside = (
            <>
              <span aria-hidden className={`tone-${s.done ? 'emerald' : s.tone} on-tone tone-shadow grid size-10 shrink-0 place-items-center rounded-xl`}>{s.done ? <Check size={22} /> : <s.icon size={23} />}</span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-bold text-ink ${s.done ? 'line-through decoration-2 opacity-70' : ''}`}>{s.title}</span>
                <span className="block text-xs text-muted">{s.done ? d0.stepDone : s.about}</span>
              </span>
              {!s.done && <ArrowRight size={18} aria-hidden className="shrink-0 text-blue rtl:-scale-x-100" />}
            </>
          );
          const style = { animationDelay: `${120 + i * 90}ms` };
          return (
            <li key={s.title}>
              {typeof s.go === 'string' ? <Link href={s.go} onClick={s.first} className={look} style={style}>{inside}</Link> : <button type="button" onClick={s.go} className={look} style={style}>{inside}</button>}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
