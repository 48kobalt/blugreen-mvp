import { db } from './db.js';
import { conflict, HttpError, notFound } from './errors.js';
import { LESSON } from './shapes.js';

// Lesson changes, shared by the screens and the coach so both do exactly the same thing (AI3).

/** A student asks their current instructor for a lesson from the instructor's catalogue. */
export async function requestLesson(
  studentId: string,
  b: { lessonTypeId: string; preferredTimes?: string; note?: string },
) {
  const pool = await db();
  const t = await pool.query<{ instructor_id: string }>(
    `select t.instructor_id from lesson_types t
       join instructor_students l on l.instructor_id = t.instructor_id and l.student_id = $2 and l.status = 'active'
      where t.id = $1 and t.active`,
    [b.lessonTypeId, studentId],
  );
  if (!t.rowCount) throw notFound('That lesson is not offered by your instructor');
  const r = await pool.query<{ id: string }>(
    `insert into lessons (student_id, instructor_id, lesson_type_id, status, request_note, preferred_times)
     values ($1, $2, $3, 'requested', $4, $5) returning id`,
    [studentId, t.rows[0].instructor_id, b.lessonTypeId, b.note ?? null, b.preferredTimes ?? null],
  );
  return (await pool.query(`${LESSON} where l.id = $1`, [r.rows[0].id])).rows[0];
}

/** A student cancels one of their requested or scheduled lessons. */
export async function cancelLessonAsStudent(studentId: string, lessonId: string) {
  const pool = await db();
  const r = await pool.query(
    `update lessons set status = 'cancelled', updated_at = now()
      where id = $1 and student_id = $2 and status in ('requested', 'scheduled')`,
    [lessonId, studentId],
  );
  if (!r.rowCount) {
    const exists = await pool.query('select 1 from lessons where id = $1 and student_id = $2', [lessonId, studentId]);
    if (!exists.rowCount) throw notFound();
    throw conflict('Only requested or scheduled lessons can be cancelled');
  }
  return (await pool.query(`${LESSON} where l.id = $1`, [lessonId])).rows[0];
}

// Which status an instructor may move a lesson to from each status.
const NEXT: Record<string, string[]> = {
  requested: ['scheduled', 'declined'],
  scheduled: ['scheduled', 'completed', 'cancelled'],
  completed: [],
  cancelled: [],
  declined: [],
};

export type InstructorLessonChange = {
  status: 'scheduled' | 'completed' | 'cancelled' | 'declined';
  scheduledStart?: string;
  location?: string | null;
};

/** An instructor schedules, reschedules, declines, completes or cancels one of their lessons. */
export async function changeLessonAsInstructor(instructorId: string, lessonId: string, b: InstructorLessonChange) {
  const pool = await db();
  const cur = await pool.query<{ status: string; scheduled_start: Date | null }>(
    'select status, scheduled_start from lessons where id = $1 and instructor_id = $2',
    [lessonId, instructorId],
  );
  if (!cur.rowCount) throw notFound();
  const from = cur.rows[0].status;
  if (!NEXT[from].includes(b.status)) throw conflict(`A ${from} lesson cannot become ${b.status}`);
  if (b.status === 'scheduled' && !b.scheduledStart && !cur.rows[0].scheduled_start) {
    throw new HttpError(400, 'invalid_request', 'scheduledStart is required to schedule a lesson');
  }
  await pool.query(
    `update lessons
        set status = $3, scheduled_start = coalesce($4, scheduled_start),
            location = case when $5::boolean then $6 else location end, updated_at = now()
      where id = $1 and instructor_id = $2 and status = $7`,
    [lessonId, instructorId, b.status, b.scheduledStart ?? null, b.location !== undefined, b.location ?? null, from],
  );
  return (await pool.query(`${LESSON} where l.id = $1`, [lessonId])).rows[0];
}
