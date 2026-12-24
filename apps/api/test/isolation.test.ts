// Talks to PostgreSQL directly as the API's role, so these checks hold even if API code has a bug.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SEED } from './seed.js';

const PLANNER_TABLES = ['planner_settings', 'study_course', 'study_topic', 'assessment', 'fixed_event', 'planner_item'];
const LIBRARY_TABLES = ['study_note', 'flashcard', 'quiz', 'quiz_question', 'quiz_attempt', 'mistake'];
const COURSE_TABLES = ['course', 'course_topic', 'course_assessment', 'course_session', 'enrollment', 'course_topic_progress'];
const NOTIFICATION_TABLES = ['notification', 'notification_preference', 'study_nudge', 'study_day', 'course_assessment_done'];
const DOCUMENT_TABLES = ['document', 'document_file', 'document_chunk'];
const FILE_TABLES = ['study_file', 'study_file_part', 'course_folder', 'document_place', 'course_link'];
const TUTOR_TABLES = ['tutor_thread', 'tutor_message', 'ai_usage'];
const TENANT_TABLES = ['department', 'membership', 'audit_event', ...PLANNER_TABLES, ...LIBRARY_TABLES, ...COURSE_TABLES, ...NOTIFICATION_TABLES, ...DOCUMENT_TABLES, ...FILE_TABLES, 'course_cover', ...TUTOR_TABLES];

let api: pg.Client;
let su: pg.Client;

beforeAll(async () => {
  api = new pg.Client({ connectionString: inject('apiUrl') });
  su = new pg.Client({ connectionString: inject('superUrl') });
  await Promise.all([api.connect(), su.connect()]);
});
afterAll(async () => {
  await Promise.all([api.end(), su.end()]);
});

interface As { user?: string; uni?: string; owner?: boolean }

/** Runs one statement as the API would: inside a transaction with the request's identity set, then rolls back. */
async function as<T extends pg.QueryResultRow = pg.QueryResultRow>(who: As, sql: string, params: unknown[] = []) {
  await api.query('BEGIN');
  try {
    await api.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.university_id', $2, true), set_config('app.platform_owner', $3, true)`,
      [who.user ?? '', who.uni ?? '', who.owner ? 'on' : ''],
    );
    return await api.query<T>(sql, params);
  } finally {
    await api.query('ROLLBACK');
  }
}

const adminA: As = { user: SEED.adminA, uni: SEED.uniA };

describe('database isolation between universities', () => {
  it('the API role is not a superuser and cannot bypass row-level security', async () => {
    const { rows } = await api.query(`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`);
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it('every table with a university_id has row-level security enabled and forced', async () => {
    const { rows } = await su.query<{ table: string; enabled: boolean; forced: boolean }>(`
      SELECT c.relname AS table, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
      FROM information_schema.columns col
      JOIN pg_class c ON c.relname = col.table_name
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = col.table_schema
      WHERE col.table_schema = 'public' AND col.column_name = 'university_id' AND c.relkind = 'r'
      ORDER BY 1`);
    expect(rows.map((r) => r.table).sort()).toEqual([...TENANT_TABLES].sort());
    for (const r of rows) expect(r, r.table).toMatchObject({ enabled: true, forced: true });
  });

  it.each(TENANT_TABLES)('%s: a university sees its own rows and none of another', async (table) => {
    const mine = await as(adminA, `SELECT count(*)::int AS n FROM ${table} WHERE university_id = $1`, [SEED.uniA]);
    const theirs = await as(adminA, `SELECT count(*)::int AS n FROM ${table} WHERE university_id = $1`, [SEED.uniB]);
    expect(mine.rows[0].n).toBeGreaterThan(0);
    expect(theirs.rows[0].n).toBe(0);
  });

  it.each([...TENANT_TABLES, 'users', 'university'])('%s: no identity set means no rows', async (table) => {
    const { rows } = await as({}, `SELECT count(*)::int AS n FROM ${table}`);
    expect(rows[0].n).toBe(0);
  });

  it('cannot write a row into another university', async () => {
    await expect(
      as(adminA, `INSERT INTO department (id, university_id, name, code, updated_at) VALUES (gen_random_uuid(), $1, 'X', 'X', now())`, [SEED.uniB]),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot change or delete another university's rows", async () => {
    const upd = await as(adminA, `UPDATE department SET name = 'hacked' WHERE id = $1`, [SEED.deptB]);
    const del = await as(adminA, `DELETE FROM department WHERE id = $1`, [SEED.deptB]);
    expect(upd.rowCount).toBe(0);
    expect(del.rowCount).toBe(0);
  });

  it('cannot move a row into another university', async () => {
    await expect(as(adminA, `UPDATE department SET university_id = $1 WHERE id = $2`, [SEED.uniB, SEED.deptA])).rejects.toThrow(
      /row-level security/,
    );
  });

  it('the audit log cannot be edited or deleted, even in your own university', async () => {
    await expect(as(adminA, `UPDATE audit_event SET action = 'x'`)).rejects.toThrow(/permission denied/);
    await expect(as(adminA, `DELETE FROM audit_event`)).rejects.toThrow(/permission denied/);
  });

  it.each(PLANNER_TABLES)("%s: a student's plan is hidden from everyone else in the same university", async (table) => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    // The student may have a plan of their own from other tests; nobody else's may show.
    const seen = await as(studentA, `SELECT count(*)::int AS n FROM ${table} WHERE user_id <> $1`, [SEED.studentA]);
    expect(seen.rows[0].n).toBe(0);
    const upd = await as(studentA, `UPDATE ${table} SET updated_at = now() WHERE user_id <> $1`, [SEED.studentA]);
    expect(upd.rowCount).toBe(0);
  });

  it.each([...LIBRARY_TABLES, ...FILE_TABLES])("%s: a student's library is hidden from everyone else in the same university", async (table) => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    const seen = await as(studentA, `SELECT count(*)::int AS n FROM ${table} WHERE user_id <> $1`, [SEED.studentA]);
    expect(seen.rows[0].n).toBe(0);
    const upd = await as(studentA, `UPDATE ${table} SET user_id = user_id WHERE user_id <> $1`, [SEED.studentA]);
    expect(upd.rowCount).toBe(0);
    const del = await as(studentA, `DELETE FROM ${table} WHERE user_id <> $1`, [SEED.studentA]);
    expect(del.rowCount).toBe(0);
  });

  it("a student's progress on official topics is theirs alone", async () => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    const seen = await as(studentA, `SELECT count(*)::int AS n FROM course_topic_progress WHERE user_id <> $1`, [SEED.studentA]);
    expect(seen.rows[0].n).toBe(0);
  });

  it('only staff can change a course, and only admins enrol', async () => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    const lecturer: As = { user: SEED.lecturerA, uni: SEED.uniA };
    for (const who of [studentA, lecturer]) {
      await expect(
        as(who, `INSERT INTO course_topic (id, university_id, course_id, title, updated_at) VALUES (gen_random_uuid(), $1, $2, 'x', now())`, [SEED.uniA, SEED.officialA]),
      ).rejects.toThrow(/row-level security/);
      await expect(
        as(who, `INSERT INTO enrollment (id, university_id, course_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, $3, 'LECTURER')`, [SEED.uniA, SEED.officialA, who.user]),
      ).rejects.toThrow(/row-level security/);
      const upd = await as(who, `UPDATE course SET title = 'hacked' WHERE id = $1`, [SEED.officialA]);
      expect(upd.rowCount).toBe(0);
    }
    // A University Admin can.
    const t = await as(adminA, `UPDATE course SET description = description WHERE id = $1`, [SEED.officialA]);
    expect(t.rowCount).toBe(1);
  });

  it("cannot hang a topic's progress or an enrolment off another university's course", async () => {
    await expect(
      as(adminA, `INSERT INTO course_topic (id, university_id, course_id, title, updated_at) VALUES (gen_random_uuid(), $1, $2, 'x', now())`, [SEED.uniA, SEED.officialB]),
    ).rejects.toThrow(/foreign key|row-level security/);
    await expect(
      as(adminA, `INSERT INTO course_topic_progress (id, university_id, user_id, topic_id, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, now())`, [SEED.uniA, SEED.adminA, SEED.officialTopicB]),
    ).rejects.toThrow(/foreign key/);
  });

  it("cannot add a question to another student's quiz", async () => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    await expect(
      as(studentA, `INSERT INTO quiz_question (id, university_id, user_id, quiz_id, prompt, choices, answer_index, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, 'x', ARRAY['a','b'], 0, now())`, [SEED.uniA, SEED.studentA, SEED.quizA]),
    ).rejects.toThrow(/foreign key/);
  });

  it("cannot put a photo on another student's note, or a part in another student's file", async () => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    const file = `INSERT INTO study_file (id, university_id, user_id, note_id, kind, title, filename, mime, size, parts, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, 'photo', 'x', 'x', 'x', 1, 1, now())`;
    await expect(as(studentA, file, [SEED.uniA, SEED.studentA, SEED.noteA])).rejects.toThrow(/foreign key/);
    await expect(as(studentA, `INSERT INTO study_file_part (file_id, n, university_id, user_id, bytes) VALUES ($1, 1, $2, $3, 'x')`, [SEED.fileA, SEED.uniA, SEED.studentA])).rejects.toThrow(/foreign key/);
  });

  it('only a course’s staff can change its cover', async () => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    expect((await as(studentA, `UPDATE course_cover SET mime = 'x' WHERE course_id = $1`, [SEED.officialA])).rowCount).toBe(0);
    expect((await as(studentA, `SELECT 1 FROM course_cover`)).rowCount).toBe(0); // Not enrolled on it.
    expect((await as(adminA, `UPDATE course_cover SET mime = mime WHERE course_id = $1`, [SEED.officialA])).rowCount).toBe(1);
  });

  it("cannot hang a topic off another student's course", async () => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    await expect(
      as(studentA, `INSERT INTO study_topic (id, university_id, user_id, course_id, title, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, 'x', now())`, [SEED.uniA, SEED.studentA, SEED.courseA]),
    ).rejects.toThrow(/foreign key/);
  });

  it('notifications are private, and staff write only to people enrolled on their course', async () => {
    const studentA: As = { user: SEED.studentA, uni: SEED.uniA };
    const ins = `INSERT INTO notification (id, university_id, user_id, kind, title, course_id) VALUES (gen_random_uuid(), $1, $2, 'course', 'x', $3)`;
    // Nobody reads another person's notifications, even in their own university.
    expect((await as(studentA, `SELECT count(*)::int AS n FROM notification WHERE user_id = $1`, [SEED.adminA])).rows[0].n).toBe(0);
    expect((await as(studentA, `SELECT count(*)::int AS n FROM notification_preference WHERE user_id = $1`, [SEED.adminA])).rows[0].n).toBe(0);
    // A member writes their own; a student cannot write to anyone else, with or without a course.
    await expect(as(studentA, ins, [SEED.uniA, SEED.studentA, null])).resolves.toBeTruthy();
    await expect(as(studentA, ins, [SEED.uniA, SEED.adminA, null])).rejects.toThrow(/row-level security/);
    await expect(as(studentA, ins, [SEED.uniA, SEED.adminA, SEED.officialA])).rejects.toThrow(/row-level security/);
    // Course staff (adminA runs SEED101) write to someone enrolled on it, and to no one who is not.
    await expect(as(adminA, ins, [SEED.uniA, SEED.studentA, SEED.officialA])).rejects.toThrow(/row-level security/);
    await su.query(`INSERT INTO enrollment (id, university_id, course_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, $3, 'STUDENT')`, [SEED.uniA, SEED.officialA, SEED.studentA]);
    try {
      await expect(as(adminA, ins, [SEED.uniA, SEED.studentA, SEED.officialA])).resolves.toBeTruthy();
      // Staff cannot read back what they wrote: it belongs to the recipient.
      expect((await as(adminA, `SELECT count(*)::int AS n FROM notification WHERE user_id = $1`, [SEED.studentA])).rows[0].n).toBe(0);
    } finally {
      await su.query(`DELETE FROM enrollment WHERE course_id = $1 AND user_id = $2`, [SEED.officialA, SEED.studentA]);
    }
    // Links stay inside the app.
    await expect(as(studentA, `INSERT INTO notification (id, university_id, user_id, kind, title, link) VALUES (gen_random_uuid(), $1, $2, 'exam', 'x', 'https://evil.example')`, [SEED.uniA, SEED.studentA])).rejects.toThrow(/notification_link/);
  });

  it('the planner job lists plans by id only, and only through its function', async () => {
    const { rows } = await as({}, `SELECT university_id, user_id FROM app_planner_due() ORDER BY university_id`);
    // Other test files may add plans of their own; the seeded ones must be there.
    expect(rows).toEqual(
      expect.arrayContaining([
        { university_id: SEED.uniA, user_id: SEED.adminA },
        { university_id: SEED.uniB, user_id: SEED.adminB },
      ]),
    );
  });

  it('a user cannot make themselves Platform Owner', async () => {
    await expect(as(adminA, `UPDATE users SET is_platform_owner = true WHERE id = $1`, [SEED.adminA])).rejects.toThrow(/permission denied/);
  });

  it('people from another university are invisible', async () => {
    const seen = await as(adminA, `SELECT email FROM users ORDER BY email`);
    const members = await su.query(
      `SELECT DISTINCT u.email FROM users u JOIN membership m ON m.user_id = u.id WHERE m.university_id = $1 ORDER BY u.email`,
      [SEED.uniA],
    );
    expect(seen.rows.map((r) => r.email)).toEqual(members.rows.map((r) => r.email));
    expect(seen.rows.map((r) => r.email)).not.toContain(SEED.emails.owner);
  });

  it('a user lists only universities they belong to; a Platform Owner lists all', async () => {
    const student = await as({ user: SEED.studentA }, `SELECT id FROM university`);
    const owner = await as({ user: SEED.owner, owner: true }, `SELECT id FROM university`);
    expect(student.rows.map((r) => r.id)).toEqual([SEED.uniA]);
    expect(owner.rows.map((r) => r.id)).toEqual(expect.arrayContaining([SEED.uniA, SEED.uniB]));
  });

  it("a Platform Owner cannot read a university's content without being a member", async () => {
    const { rows } = await as({ user: SEED.owner, owner: true }, `SELECT count(*)::int AS n FROM department`);
    expect(rows[0].n).toBe(0);
  });
});
