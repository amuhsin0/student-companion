'use client';

// How a finished exam or assignment went: five blocks to choose from, a mark for those who want to add one, and the badge that
// shows it beside the title.
import { Check, Smiley, SmileyMeh, SmileySad, Star, Trophy, X, type IconType } from '@/components/icons';
import { useId, useState } from 'react';
import { celebrate } from '@/lib/celebrate';
import { latinDigits } from '@/lib/i18n/format';
import type { Result } from '@/lib/planner';
import { useI18n } from './i18n-provider';

/** From bad to excellent: each its own face and colour. */
const LOOK: { icon: IconType; tone: string; height: string }[] = [
  { icon: SmileySad, tone: 'rose', height: 'h-14' },
  { icon: SmileyMeh, tone: 'amber', height: 'h-16' },
  { icon: Smiley, tone: 'blue', height: 'h-18' },
  { icon: Star, tone: 'emerald', height: 'h-20' },
  { icon: Trophy, tone: 'violet', height: 'h-22' },
];
/** What the last mark was out of, offered again for the next. */
const OUT_OF = 'zanora-mark-of';
const remembered = () => { try { return localStorage.getItem(OUT_OF) ?? ''; } catch { return ''; } };
const plain = (n: number) => String(Math.round(n * 100) / 100);

type Rated = Partial<Result> & { title: string };
/** Says whether it was saved. */
type Save = (how: Partial<Result>) => Promise<boolean>;

/** Beside a finished exam: how it went and the mark. Tapping it opens the box again; not rated yet, it asks. */
export function ResultBadge({ exam, open, onOpen }: { exam: Rated; open: boolean; onOpen?: () => void }) {
  const { t, fill } = useI18n();
  const tr = t.result;
  const look = exam.rating ? LOOK[exam.rating - 1] : null;
  const Icon = look?.icon ?? Star;
  const mark = exam.mark != null && exam.markOf ? `${plain(exam.mark)}/${plain(exam.markOf)}` : null;
  const shown = (
    <>
      <Icon size={16} aria-hidden />
      <span className="whitespace-nowrap">{exam.rating ? tr.ratings[exam.rating - 1] : mark ? tr.mark : tr.rate}</span>
      {mark && <bdi dir="ltr" className="tabular-nums">{mark}</bdi>}
    </>
  );
  const look0 = `inline-flex min-h-7 flex-wrap items-center gap-x-1.5 rounded-[14px] px-2.5 py-0.5 text-xs font-bold ${look ? `tone-${look.tone} on-tone text-white` : 'bg-blue-pale text-blue'}`;
  if (!onOpen) return <span className={look0}>{shown}</span>;
  return (
    <button type="button" onClick={onOpen} aria-expanded={open} aria-label={exam.rating ? `${fill(tr.rated, { title: exam.title, rating: tr.ratings[exam.rating - 1]! })}. ${fill(tr.change, { title: exam.title })}` : `${exam.title}: ${tr.rate}`} className={`${look0} transition-transform active:scale-95`}>
      {shown}
    </button>
  );
}

/** The box that opens under an exam once it is finished. A tap on a block saves it; the mark is there for those who want it. */
export function ResultBox({ exam, busy, save, onClose, className = '' }: { exam: Rated; busy: boolean; save: Save; onClose: () => void; className?: string }) {
  const { t, fill, num } = useI18n();
  const tr = t.result;
  const id = useId();
  const [picked, setPicked] = useState(exam.rating ?? null);
  const [mark, setMark] = useState(exam.mark != null ? plain(exam.mark) : '');
  const [outOf, setOutOf] = useState(() => (exam.markOf ? plain(exam.markOf) : remembered() || '100'));
  const [saved, setSaved] = useState(false);

  const read = (text: string) => { const s = latinDigits(text).replace(/[٫,]/g, '.').trim(); return s && /^\d+(\.\d*)?$/.test(s) ? Number(s) : null; };
  const m = read(mark);
  const of = read(outOf);
  const tooHigh = m !== null && of !== null && m > of;
  const gone = !mark.trim() && exam.mark != null;
  const fits = m !== null && of !== null && of > 0 && of <= 10_000 && !tooHigh;
  const changed = gone || (fits && (m !== (exam.mark ?? null) || of !== (exam.markOf ?? null)));

  const rate = (n: number, el: HTMLElement) => {
    const was = picked;
    setPicked(n);
    if (n >= 4) celebrate(el, { count: n === 5 ? 26 : 14, power: 0.7 });
    void save({ rating: n }).then((ok) => (ok ? setSaved(true) : setPicked(was)));
  };

  return (
    <section aria-labelledby={id} className={`result-box w-full rounded-2xl border border-line bg-surface-solid p-3 ${className}`}>
      <div className="flex items-center gap-2">
        <p id={id} className="min-w-0 flex-1 text-sm font-extrabold text-ink">{tr.title}</p>
        <button type="button" onClick={onClose} aria-label={tr.close} className="-me-1 grid size-9 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-bg-subtle hover:text-ink"><X size={18} /></button>
      </div>
      <div role="radiogroup" aria-labelledby={id} className="mt-1 grid grid-cols-5 items-end gap-1.5 sm:gap-2.5">
        {LOOK.map(({ icon: Icon, tone, height }, i) => {
          const on = picked === i + 1;
          return (
            <button
              key={tone} type="button" role="radio" aria-checked={on} disabled={busy} onClick={(e) => rate(i + 1, e.currentTarget)}
              className="group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl active:scale-95 disabled:cursor-wait"
            >
              <span aria-hidden style={{ animationDelay: `${i * 45}ms` }} className={`result-step tone-${tone} color-block grid w-full place-items-center ${height} !rounded-2xl transition-[opacity,filter,outline-color] duration-200 outline-3 outline-offset-2 ${on ? 'outline-ink' : 'outline-transparent'} ${picked && !on ? 'opacity-45 saturate-50 group-hover:opacity-90' : ''}`}>
                <Icon size={30} className={`transition-transform duration-300 group-hover:scale-115 ${on ? 'scale-115' : ''}`} />
              </span>
              <span className={`-mx-1 min-h-8 text-center text-3xs leading-tight tracking-tight [overflow-wrap:normal] sm:text-xs ${on ? 'font-bold text-ink' : 'font-semibold text-muted'}`}>{tr.ratings[i]}</span>
            </button>
          );
        })}
      </div>
      <form
        className="mt-2 border-t border-line pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!changed) return;
          if (of) try { localStorage.setItem(OUT_OF, plain(of)); } catch { /* Asked again next time. */ }
          void save(gone ? { mark: null, markOf: null } : { mark: m, markOf: of }).then(setSaved);
        }}
      >
        <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
          <label className="min-w-0 flex-1 basis-24 text-xs font-bold text-ink">
            {tr.mark} <span className="font-medium text-muted">({tr.optional})</span>
            <input inputMode="decimal" dir="ltr" maxLength={7} value={mark} placeholder={tr.markPlaceholder} onChange={(e) => { setMark(e.target.value); setSaved(false); }} className="input mt-1 w-full tabular-nums" />
          </label>
          <span className="pb-3 text-sm font-semibold text-muted">{tr.outOf}</span>
          <input inputMode="decimal" dir="ltr" maxLength={7} aria-label={tr.outOf} value={outOf} onChange={(e) => { setOutOf(e.target.value); setSaved(false); }} className="input w-20 tabular-nums" />
          <button disabled={!changed || busy} className="btn-primary min-h-11">{t.common.save}</button>
        </div>
        {tooHigh ? <p role="alert" className="mt-1.5 text-xs font-semibold text-error">{fill(tr.tooHigh, { n: num(of ?? 0) })}</p>
          : saved ? <p role="status" className="fade-in mt-1.5 flex items-center gap-1 text-xs font-bold text-success"><Check size={16} aria-hidden />{tr.saved}</p>
          : <p className="mt-1.5 text-xs text-muted">{tr.markHint}</p>}
      </form>
    </section>
  );
}
