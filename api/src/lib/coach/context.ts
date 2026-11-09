import { db } from '../db.js';
import { notFound } from '../errors.js';

// What the coach may read. Every query here is scoped on the server to the signed-in person:
// a student's own notes and lessons, or an instructor's own current students (AI7, X2). The
// model never gets a way to name another account's data.

export interface NoteSource {
  noteId: string;
  lessonId: string | null;
  lessonTitle: string | null;
  /** The lesson's date, or when the note was written if it has no lesson. */
  date: string;
  author: string | null;
  /** Written by the student themselves, not their instructor. */
  ownNote: boolean;
}

interface NoteRow {
  id: string;
  body: string;
  lesson_id: string | null;
  lesson_title: string | null;
  date: Date;
  author: string | null;
  own: boolean;
  author_id: string | null;
  lesson_instructor: string | null;
}

const NOTE_SELECT = `
  select n.id, n.body, n.lesson_id, coalesce(t.title, l.former_lesson_title) as lesson_title,
         coalesce(l.scheduled_start, n.created_at) as date,
         coalesce(a.display_name, n.former_author) as author, n.author_id = n.student_id as own,
         n.author_id, l.instructor_id as lesson_instructor
    from golf_notes n
    left join lessons l on l.id = n.lesson_id
    left join lesson_types t on t.id = l.lesson_type_id
    left join users a on a.id = n.author_id`;

/** Words of the question as an OR query, so any matching word counts. */
const ANY_WORD = `replace(plainto_tsquery('english', $2)::text, '&', '|')`;

/**
 * The student's notes most relevant to the question, plus the latest few for context. Only the
 * student's own notes: $1 is always the signed-in student.
 */
export async function findNotes(studentId: string, question: string, limit = 8): Promise<NoteRow[]> {
  const pool = await db();
  const matched = question.trim()
    ? (
        await pool.query<NoteRow>(
          `${NOTE_SELECT}
            where n.student_id = $1 and ${ANY_WORD} <> '' and n.search @@ (${ANY_WORD})::tsquery
            order by ts_rank(n.search, (${ANY_WORD})::tsquery) desc, n.created_at desc
            limit $3`,
          [studentId, question, limit],
        )
      ).rows
    : [];
  const recent = (
    await pool.query<NoteRow>(`${NOTE_SELECT} where n.student_id = $1 order by n.created_at desc limit 4`, [studentId])
  ).rows;
  const seen = new Set(matched.map((n) => n.id));
  return [...matched, ...recent.filter((n) => !seen.has(n.id))].slice(0, limit + 2);
}

/** Numbers notes n1, n2… for the prompt, and remembers what each one points to. */
export class NoteRefs {
  private byRef = new Map<string, NoteSource>();
  private byId = new Map<string, string>();

  add(n: NoteRow): string {
    const existing = this.byId.get(n.id);
    if (existing) return existing;
    const ref = `n${this.byRef.size + 1}`;
    this.byRef.set(ref, {
      noteId: n.id,
      lessonId: n.lesson_id,
      lessonTitle: n.lesson_title,
      date: n.date.toISOString(),
      author: n.author,
      ownNote: n.own,
    });
    this.byId.set(n.id, ref);
    return ref;
  }

  /** The note as the model sees it. */
  render(n: NoteRow): string {
    const ref = this.add(n);
    const day = n.date.toISOString().slice(0, 10);
    const lesson = n.lesson_title ? `lesson "${n.lesson_title}"` : 'no lesson';
    const who = n.own ? 'the golfer\'s own note' : `from ${n.author ?? 'their instructor'}`;
    return `[${ref}] ${day} · ${lesson} · ${who}:\n${n.body.slice(0, 1500)}`;
  }

  resolve(refs: string[]): NoteSource[] {
    return [...new Set(refs)].map((r) => this.byRef.get(r)).filter((s): s is NoteSource => !!s);
  }
}

export async function studentContext(studentId: string) {
  const pool = await db();
  const r = await pool.query<{
    display_name: string;
    handicap: number | null;
    goals: string | null;
    home_course: string | null;
    dominant_hand: string | null;
    instructor: string | null;
    instructor_status: string | null;
  }>(
    `select u.display_name, p.handicap::float as handicap, p.goals, p.home_course, p.dominant_hand,
            i.display_name as instructor, l.status as instructor_status
       from users u
       left join student_profiles p on p.user_id = u.id
       left join instructor_students l on l.student_id = u.id
       left join users i on i.id = l.instructor_id
      where u.id = $1`,
    [studentId],
  );
  return r.rows[0];
}

export async function myLessons(studentId: string) {
  const r = await (await db()).query(
    `select l.id, l.status, l.scheduled_start as "scheduledStart", l.location, t.title as "lessonType",
            coalesce(i.display_name, l.former_instructor) as instructor
       from lessons l
       left join users i on i.id = l.instructor_id
       left join lesson_types t on t.id = l.lesson_type_id
      where l.student_id = $1
      order by coalesce(l.scheduled_start, l.created_at) desc limit 20`,
    [studentId],
  );
  return r.rows;
}

/** The current instructor's active catalogue, if the student has an instructor. */
export async function myInstructorCatalogue(studentId: string) {
  const r = await (await db()).query(
    `select t.id, t.title, t.description, t.duration_minutes as "durationMinutes", t.price_cents as "priceCents", t.currency
       from lesson_types t
       join instructor_students l on l.instructor_id = t.instructor_id and l.student_id = $1 and l.status = 'active'
      where t.active order by t.title`,
    [studentId],
  );
  return r.rows;
}

// Instructor side: only the instructor's own students.

export async function myStudents(instructorId: string) {
  const r = await (await db()).query(
    `select u.id, u.display_name as name, l.status,
            (select max(coalesce(x.scheduled_start, x.created_at)) from lessons x
              where x.student_id = u.id and x.instructor_id = $1 and x.status = 'completed') as "lastLesson",
            p.handicap::float as handicap, p.goals
       from instructor_students l
       join users u on u.id = l.student_id
       left join student_profiles p on p.user_id = u.id
      where l.instructor_id = $1
      order by l.status, u.display_name`,
    [instructorId],
  );
  return r.rows;
}

/** Throws unless studentId is one of this instructor's current (active) students. */
export async function assertMyStudent(instructorId: string, studentId: string): Promise<void> {
  const r = await (await db()).query(
    `select 1 from instructor_students where instructor_id = $1 and student_id = $2 and status = 'active'`,
    [instructorId, studentId],
  );
  if (!r.rowCount) throw notFound('Not one of your current students');
}

export async function studentLessonsForInstructor(instructorId: string, studentId: string) {
  await assertMyStudent(instructorId, studentId);
  const r = await (await db()).query(
    `select l.id, l.status, l.scheduled_start as "scheduledStart", l.location, t.title as "lessonType"
       from lessons l left join lesson_types t on t.id = l.lesson_type_id
      where l.student_id = $1 and l.instructor_id = $2
      order by coalesce(l.scheduled_start, l.created_at) desc limit 30`,
    [studentId, instructorId],
  );
  return r.rows;
}

/**
 * A current student's notes for their instructor. Notes from earlier instructors only when the
 * student agreed to share their history (IN5).
 */
export async function studentNotesForInstructor(instructorId: string, studentId: string, query: string) {
  await assertMyStudent(instructorId, studentId);
  const shares = (
    await (await db()).query<{ s: boolean }>('select shares_history s from instructor_students where instructor_id = $1 and student_id = $2', [
      instructorId,
      studentId,
    ])
  ).rows[0]?.s;
  const notes = await findNotes(studentId, query, 12);
  return notes
    .filter((n) => shares || n.own || n.author_id === instructorId || n.lesson_instructor === instructorId)
    .slice(0, 8);
}

export async function instructorLessons(instructorId: string) {
  const r = await (await db()).query(
    `select l.id, l.status, l.scheduled_start as "scheduledStart", l.location, t.title as "lessonType",
            s.display_name as student
       from lessons l
       join users s on s.id = l.student_id
       left join lesson_types t on t.id = l.lesson_type_id
      where l.instructor_id = $1 and (l.status in ('requested', 'scheduled') or l.updated_at > now() - interval '30 days')
      order by coalesce(l.scheduled_start, l.created_at) limit 40`,
    [instructorId],
  );
  return r.rows;
}
