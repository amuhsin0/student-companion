'use client';

import { Check, GraduationCap, ImagePlus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { COURSE_COLORS, coverUrl, type CourseColor } from '@/lib/courses';
import { coverPhoto } from '@/lib/photo';
import { useI18n } from './i18n-provider';
import { Star, cssVars } from './ui';

/** The address of a course's cover photo once it is here; null until then, or when the course has none. */
export function useCover(uni: string, course: { id: string; coverAt: string | null } | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const id = course?.id;
  const at = course?.coverAt ?? null;
  useEffect(() => {
    setUrl(null);
    if (!id || !at) return;
    let gone = false;
    coverUrl(uni, { id, coverAt: at }).then((u) => !gone && setUrl(u)).catch(() => {});
    return () => { gone = true; };
  }, [uni, id, at]);
  return url;
}

/** A course's banner: its photo, or its colour with soft circles and a cap drawn in. */
export function Cover({ color, photo, className = '', children }: { color: CourseColor; photo?: string | null; className?: string; children?: React.ReactNode }) {
  return (
    <div className={`tone-${color} relative isolate overflow-hidden text-white ${className}`}>
      {photo ? (
        <>
          <img src={photo} alt="" className="fade-in absolute inset-0 -z-10 size-full object-cover" />
          {/* Darkens the photo, so the white words on it can be read whatever it shows. */}
          <span aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/35 to-black/30" />
        </>
      ) : (
        <>
          <span aria-hidden className="absolute -end-8 -top-10 size-32 rounded-full bg-white/10" />
          <span aria-hidden className="absolute -bottom-12 end-20 size-24 rounded-full bg-white/10" />
          <span aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgb(255_255_255/0.18)_1px,transparent_0)] [background-size:14px_14px] opacity-60" />
          <GraduationCap aria-hidden size={70} strokeWidth={1.5} className="absolute -bottom-3 end-3 -rotate-12 text-white/25 transition-transform duration-500 motion-safe:group-hover:rotate-0 motion-safe:group-hover:scale-110" />
          <Star className="sparkle absolute end-24 top-4 size-3 text-white/70" style={cssVars({ '--t': '3s' })} />
        </>
      )}
      {children}
    </div>
  );
}

/** A course's code on its banner, for courses that have one. */
export function CodeBadge({ code }: { code: string | null }) {
  return code ? <span className="rounded-lg bg-white/20 px-2 py-0.5 font-mono text-xs font-bold tracking-wide ring-1 ring-white/25">{code}</span> : null;
}

/** The colours to choose from, as round swatches. */
export function ColorPicker({ value, onChange }: { value: CourseColor; onChange: (c: CourseColor) => void }) {
  const { t } = useI18n();
  return (
    <div role="radiogroup" aria-label={t.courses.color} className="flex flex-wrap gap-2">
      {COURSE_COLORS.map((c) => {
        const on = c === value;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={t.courses.colors[c]}
            title={t.courses.colors[c]}
            onClick={() => onChange(c)}
            className={`tone-${c} grid size-9 place-items-center rounded-full text-white transition-transform hover:scale-110 ${on ? 'ring-2 ring-blue ring-offset-2 ring-offset-surface-solid' : ''}`}
          >
            {on && <Check size={16} strokeWidth={3} aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}

/** Choosing a cover photo: made smaller here, and shown at once. */
export function CoverPhotoButton({ has, onPick, onRemove, onError }: { has: boolean; onPick: (photo: Blob) => void; onRemove: () => void; onError: (e: unknown) => void }) {
  const { t } = useI18n();
  const co = t.courses;
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="image/*,.heic,.heif"
        aria-label={co.coverPhoto}
        className="sr-only"
        tabIndex={-1}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setReading(true);
          try {
            onPick(await coverPhoto(file));
          } catch (err) {
            onError(err);
          } finally {
            setReading(false);
          }
        }}
      />
      <button type="button" disabled={reading} onClick={() => input.current?.click()} className="btn-ghost px-3 py-2 text-sm font-semibold">
        <ImagePlus size={16} aria-hidden />{reading ? co.readingPhoto : has ? co.changePhoto : co.usePhoto}
      </button>
      {has && (
        <button type="button" onClick={onRemove} className="btn-ghost px-3 py-2 text-sm font-semibold hover:text-error">
          <Trash2 size={15} aria-hidden />{co.removePhoto}
        </button>
      )}
    </div>
  );
}
