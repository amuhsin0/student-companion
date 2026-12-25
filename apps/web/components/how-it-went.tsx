'use client';

// On Home, the day after an exam or a deadline: how did it go? One at a time, and never again once it is closed.
import { Exam, FileUp } from '@/components/icons';
import { useEffect, useState } from 'react';
import { HAND_IN, addDays, toMin, type Assessment, type Course, type PlannerApi } from '@/lib/planner';
import { ResultBox } from './exam-result';
import { useI18n } from './i18n-provider';
import { IconTile } from './ui';

const CLOSED = 'zanora-asked';
const closed = (): string[] => { try { return JSON.parse(localStorage.getItem(CLOSED) ?? '[]') as string[]; } catch { return []; } };

export function HowItWent({ assessments, courses, today, now, client, onSaved, className = '' }: {
  assessments: Assessment[]; courses: Course[]; today: string; now: number; client: PlannerApi; onSaved: () => void; className?: string;
}) {
  const { t, day, parts, err } = useI18n();
  const [asked, setAsked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Over: a day before today, or today, three hours after it began. After a week it is too late to ask.
  useEffect(() => {
    if (asked) return;
    const skip = closed();
    const over = assessments.filter((a) => !a.done && !skip.includes(a.id) && a.date >= addDays(today, -7) && (a.date < today || (a.date === today && !!a.time && toMin(a.time) + 180 <= now)));
    const last = over.sort((a, b) => (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? '')))[0];
    if (last) setAsked(last.id);
  }, [assessments, today, now, asked]);

  const a = assessments.find((x) => x.id === asked);
  if (!a) return null;
  const exam = !HAND_IN.has(a.type);
  return (
    <section className={`card fade-in p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex items-center gap-3">
        <IconTile icon={exam ? Exam : FileUp} tone={exam ? 'rose' : 'amber'} />
        <div className="min-w-0">
          <p dir="auto" className="truncate text-md font-extrabold text-ink">{a.title}</p>
          <p className="text-xs text-muted">{parts([courses.find((c) => c.id === a.courseId)?.title, day(a.date)])}</p>
        </div>
      </div>
      <ResultBox
        key={a.id} exam={a} busy={busy} className="!border-0 !bg-transparent !p-0"
        save={async (how) => {
          setBusy(true);
          setError(null);
          try {
            await client.setResult(a.id, how);
            onSaved();
            return true;
          } catch (e) {
            setError(err(e));
            return false;
          } finally {
            setBusy(false);
          }
        }}
        onClose={() => {
          try { localStorage.setItem(CLOSED, JSON.stringify([...closed(), a.id].slice(-60))); } catch { /* It asks again. */ }
          setAsked(null);
        }}
      />
      {error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
    </section>
  );
}
