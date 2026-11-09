import { assertOpenSlot } from './availability.js';
import { db } from './db.js';
import { conflict, HttpError, notFound } from './errors.js';
import { notify } from './notifications.js';
import { LESSON } from './shapes.js';

// Lesson changes, shared by the screens and the coach so both do exactly the same thing (AI3).
// Each change tells the other person (N1).

/** "Sat, Nov 14, 9:00 AM CST" in a time zone (the recipient's, or UTC). */
export function fmtIn(iso: string | Date, tz: string | null | undefined): string {
  const d = new Date(iso);
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: tz || 'UTC',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

/** A person's chosen time zone, or their instructor profile's, for notification text. */
async function zoneOf(userId: string): Promise<string | null> {
  const r = await (await db()).query<{ tz: string | null }>(
    `select coalesce(s.time_zone, p.time_zone) tz from users u
       left join user_settings s on s.user_id = u.id left join instructor_profiles p on p.user_id = u.id
      where u.id = $1`,
    [userId],
  );
  return r.rows[0]?.tz ?? null;
}

interface LessonFacts {
  student_id: string;
  instructor_id: string | null;
  student: string;
  instructor: string | null;
  title: string | null;
  start: Date | null;
}

async function facts(lessonId: string): Promise<LessonFacts> {
  const r = await (await db()).query<LessonFacts>(
    `select l.student_id, l.instructor_id, s.display_name as student, i.display_name as instructor,
            coalesce(t.title, l.former_lesson_title) as title, coalesce(l.scheduled_start, l.requested_start) as start
       from lessons l join users s on s.id = l.student_id left join users i on i.id = l.instructor_id
       left join lesson_types t on t.id = l.lesson_type_id
      where l.id = $1`,
    [lessonId],
  );
  return r.rows[0];
}

/**
 * A student asks for a lesson from their instructor's catalogue at one of the instructor's open
 * times (ST4). Allowed while the student's request to join is still waiting (ST2), so they can
 * ask to join and pick their first lesson together.
 */
export async function requestLesson(studentId: string, b: { lessonTypeId: string; requestedStart: string; note?: string }) {
  const pool = await db();
  const t = await pool.query<{ instructor_id: string; duration_minutes: number }>(
    `select t.instructor_id, t.duration_minutes from lesson_types t
       join instructor_students l on l.instructor_id = t.instructor_id and l.student_id = $2 and l.status in ('pending', 'active')
      where t.id = $1 and t.active`,
    [b.lessonTypeId, studentId],
  );
  if (!t.rowCount) throw notFound('That lesson is not offered by your instructor');
  const { instructor_id, duration_minutes } = t.rows[0];
  await assertOpenSlot(instructor_id, duration_minutes, b.requestedStart);
  const r = await pool.query<{ id: string }>(
    `insert into lessons (student_id, instructor_id, lesson_type_id, status, request_note, requested_start)
     values ($1, $2, $3, 'requested', $4, $5) returning id`,
    [studentId, instructor_id, b.lessonTypeId, b.note ?? null, b.requestedStart],
  );
  const f = await facts(r.rows[0].id);
  await notify(instructor_id, {
    kind: 'lesson',
    title: `${f.student} requested a lesson`,
    body: `${f.title ?? 'Lesson'}, ${fmtIn(b.requestedStart, await zoneOf(instructor_id))}${b.note ? `: "${b.note}"` : ''}`,
    link: '/instructor/lessons',
  });
  return (await pool.query(`${LESSON} where l.id = $1`, [r.rows[0].id])).rows[0];
}

/** A student cancels one of their requested or scheduled lessons. The instructor is told. */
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
  const f = await facts(lessonId);
  if (f.instructor_id) {
    await notify(f.instructor_id, {
      kind: 'lesson',
      title: `${f.student} cancelled a lesson`,
      body: `${f.title ?? 'Lesson'}${f.start ? `, ${fmtIn(f.start, await zoneOf(f.instructor_id))}` : ''}`,
      link: '/instructor/lessons',
    });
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

const VERB: Record<InstructorLessonChange['status'], string> = {
  scheduled: 'scheduled',
  completed: 'marked complete',
  cancelled: 'cancelled',
  declined: 'declined',
};

/**
 * An instructor schedules (by default at the time the student picked), moves, declines, completes
 * or cancels one of their lessons. The student is told.
 */
export async function changeLessonAsInstructor(instructorId: string, lessonId: string, b: InstructorLessonChange) {
  const pool = await db();
  const cur = await pool.query<{ status: string; scheduled_start: Date | null; requested_start: Date | null }>(
    'select status, scheduled_start, requested_start from lessons where id = $1 and instructor_id = $2',
    [lessonId, instructorId],
  );
  if (!cur.rowCount) throw notFound();
  const { status: from, scheduled_start, requested_start } = cur.rows[0];
  if (!NEXT[from].includes(b.status)) throw conflict(`A ${from} lesson cannot become ${b.status}`);
  const start = b.scheduledStart ?? scheduled_start?.toISOString() ?? requested_start?.toISOString();
  if (b.status === 'scheduled' && !start) {
    throw new HttpError(400, 'invalid_request', 'scheduledStart is required to schedule a lesson');
  }
  await pool.query(
    `update lessons
        set status = $3, scheduled_start = case when $3 = 'scheduled' then $4::timestamptz else scheduled_start end,
            location = case when $5::boolean then $6 else location end, updated_at = now()
      where id = $1 and instructor_id = $2 and status = $7`,
    [lessonId, instructorId, b.status, start ?? null, b.location !== undefined, b.location ?? null, from],
  );
  const f = await facts(lessonId);
  const moved = from === 'scheduled' && b.status === 'scheduled';
  await notify(f.student_id, {
    kind: 'lesson',
    title: `${f.instructor ?? 'Your instructor'} ${moved ? 'moved' : VERB[b.status]} your lesson`,
    body: `${f.title ?? 'Lesson'}${f.start && b.status !== 'declined' ? `, ${fmtIn(f.start, await zoneOf(f.student_id))}` : ''}`,
    link: '/student/lessons',
  });
  return (await pool.query(`${LESSON} where l.id = $1`, [lessonId])).rows[0];
}
