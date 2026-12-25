'use client';

import { Check, PencilLine, Plus, X } from '@/components/icons';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { CodeBadge, ColorPicker, Cover, CoverPhotoButton, useCover } from '@/components/course-cover';
import { useI18n } from '@/components/i18n-provider';
import { IconTile } from '@/components/ui';
import { colorOf, type CourseDetail, type CourseFields, type CoursesApi, type CourseColor, type Department } from '@/lib/courses';

/** What to do with the cover photo when the form is saved. */
export type CoverChange = { kind: 'keep' } | { kind: 'remove' } | { kind: 'set'; photo: Blob };

/**
 * The form for a new course and for changing one: its name, its colour or photo, and the details. The banner at the top
 * shows how it will look. Lecturers cannot change what belongs to the university's admins (code, term, department).
 */
export function CourseForm({ uni, course, start, personal, client, busy, onSave, onCancel }: {
  uni: string;
  course?: CourseDetail;
  /** What a new course starts with: a colour no other course has, and the term of the others. */
  start?: { color: CourseColor; term: string };
  personal: boolean;
  client: CoursesApi;
  busy: boolean;
  onSave: (f: Partial<CourseFields>, cover: CoverChange) => void;
  onCancel: () => void;
}) {
  const { t, fill, err, parts } = useI18n();
  const co = t.courses;
  const id = useId();
  const all = !course || course.myRole === 'admin';
  const [f, setF] = useState(() => ({
    title: course?.title ?? '',
    code: course?.code ?? '',
    term: course?.term ?? start?.term ?? '',
    difficulty: course?.difficulty ?? 3,
    departmentId: course?.department?.id ?? '',
    color: course ? colorOf(course) : start?.color ?? 'blue',
  }));
  const [departments, setDepartments] = useState<Department[]>([]);
  const [cover, setCover] = useState<CoverChange>({ kind: 'keep' });
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useCover(uni, course ?? null);

  useEffect(() => {
    client.departments().then((d) => {
      setDepartments(d);
      if (!course) setF((x) => ({ ...x, departmentId: x.departmentId || d[0]?.id || '' }));
    }).catch(() => {});
  }, [client, course]);
  useEffect(() => {
    if (cover.kind !== 'set') return setPicked(null);
    const url = URL.createObjectURL(cover.photo);
    setPicked(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  const photo = cover.kind === 'set' ? picked : cover.kind === 'remove' ? null : current;
  const hasPhoto = cover.kind === 'set' || (cover.kind === 'keep' && !!course?.coverAt);
  const department = departments.find((d) => d.id === f.departmentId)?.name;

  return (
    <form
      className="card fade-in mb-6 overflow-hidden"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(
          {
            title: f.title.trim(),
            difficulty: f.difficulty,
            color: f.color,
            ...(all ? { code: f.code.trim() || null, term: f.term.trim(), departmentId: f.departmentId || null } : {}),
          },
          cover,
        );
      }}
    >
      <Cover color={f.color} photo={photo} className="group flex min-h-32 items-end px-5 pb-4 pt-5 sm:px-6">
        <div className="relative min-w-0">
          <CodeBadge code={f.code.trim().toUpperCase() || null} />
          <p dir="auto" className="mt-2 truncate text-xl font-bold">{f.title.trim() || co.titlePlaceholder}</p>
          <p className="truncate text-sm text-white/85">{parts([f.term.trim(), department])}</p>
        </div>
      </Cover>
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <IconTile icon={course ? PencilLine : Plus} tone="emerald" size="sm" />
          <h2 className="font-semibold text-ink">{course ? co.editCourse : co.newCourse}</h2>
        </div>

        <Field id={`${id}-title`} label={co.titlePlaceholder}>
          <input id={`${id}-title`} dir="auto" autoFocus={!course} maxLength={160} placeholder={co.titleExample} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className="input w-full" />
        </Field>

        <div>
          <p className="text-sm font-medium text-ink">{co.look}</p>
          <p className="mb-2.5 mt-0.5 text-xs text-muted">{hasPhoto ? co.lookPhotoHint : co.lookHint}</p>
          <ColorPicker value={f.color} onChange={(color) => setF({ ...f, color })} />
          <div className="mt-3">
            <CoverPhotoButton
              has={hasPhoto}
              onPick={(p) => { setError(null); setCover({ kind: 'set', photo: p }); }}
              onRemove={() => setCover(course?.coverAt ? { kind: 'remove' } : { kind: 'keep' })}
              onError={(e) => setError(err(e))}
            />
          </div>
          {error && <p role="alert" className="mt-2 text-xs text-error">{error}</p>}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {all && (
            <Field id={`${id}-term`} label={co.term}>
              <input id={`${id}-term`} dir="auto" maxLength={32} placeholder={co.termPlaceholder} value={f.term} onChange={(e) => setF({ ...f, term: e.target.value })} className="input w-full" />
            </Field>
          )}
          {all && (
            <Field id={`${id}-code`} label={co.code} optional hint={co.codeHint}>
              <input id={`${id}-code`} maxLength={32} placeholder={co.codePlaceholder} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className="input w-full" />
            </Field>
          )}
          {all && (departments.length > 0 || !personal) && (
            <Field id={`${id}-dept`} label={co.department}>
              <select id={`${id}-dept`} value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })} className="input w-full">
                <option value="">{co.noDepartment}</option>
                {/* In a personal space a department has no code of its own: its name stands in for it. */}
                {departments.map((d) => <option key={d.id} value={d.id}>{personal ? d.name : `${d.code}${t.common.dot}${d.name}`}</option>)}
              </select>
            </Field>
          )}
          {all && personal && !departments.length && (
            <div>
              <p className="text-sm font-medium text-ink">{co.department}</p>
              <Link href="/settings?box=profile" className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-blue hover:underline"><Plus size={17} aria-hidden />{co.addDepartments}</Link>
            </div>
          )}
          <Field id={`${id}-hard`} label={t.setup.difficulty}>
            <select id={`${id}-hard`} value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: Number(e.target.value) })} className="input w-full">
              {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{fill(t.setup.difficultyN, { n: d })}</option>)}
            </select>
          </Field>
        </div>

        <div className="flex flex-wrap gap-2">
          <button disabled={busy || !f.title.trim() || (all && !f.term.trim())} className="btn-primary">
            <Check size={18} aria-hidden />{busy ? t.common.saving : course ? t.common.save : co.create}
          </button>
          <button type="button" onClick={onCancel} className="btn-ghost px-4 py-2 text-sm"><X size={18} aria-hidden />{t.common.cancel}</button>
        </div>
      </div>
    </form>
  );
}

function Field({ id, label, optional = false, hint, children }: { id: string; label: string; optional?: boolean; hint?: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
        {label}{optional && <span className="font-normal text-muted"> ({t.common.optional})</span>}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
