import { openSlots } from '../lib/availability.js';
import { db } from '../lib/db.js';
import { HttpError, notFound } from '../lib/errors.js';
import { id, route } from '../lib/http.js';
import { LESSON_TYPE } from '../lib/shapes.js';

// The instructor catalogue (ST1). Students find instructors by name, place or focus; only
// instructors who chose to be listed appear, plus the student's own instructor. The instructor
// key is never exposed.

/** The focus areas students filter by; instructors pick theirs on their profile. */
export const FOCUS = ['driving', 'irons', 'chipping', 'putting', 'short game', 'course management', 'beginners'];

const INSTRUCTOR = `
  select u.id, u.display_name as "displayName", u.photo_updated_at as "photoUpdatedAt", p.bio, p.location,
         p.city, p.region, p.specialties, p.certifications, coalesce(p.listed, false) as listed
    from users u
    join user_roles r on r.user_id = u.id and r.role = 'instructor'
    left join instructor_profiles p on p.user_id = u.id`;

route('instructors', 'instructors', {
  // ?q= name or place; ?focus= one focus area.
  GET: {
    access: 'user',
    handler: async ({ query, user }) => {
      const q = (query.get('q') ?? '').trim().slice(0, 100);
      const focus = (query.get('focus') ?? '').trim().toLowerCase();
      const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const r = await (await db()).query(
        `${INSTRUCTOR}
          where u.id <> $1
            and (coalesce(p.listed, false)
                 or exists (select 1 from instructor_students l where l.student_id = $1 and l.instructor_id = u.id))
            and (u.display_name ilike $2 or p.location ilike $2 or p.city ilike $2 or p.region ilike $2)
            and ($3 = '' or exists (select 1 from unnest(p.specialties) s where lower(s) = $3))
          order by u.display_name limit 50`,
        [user.id, pattern, focus],
      );
      return r.rows;
    },
  },
});

route('instructor-focus', 'instructors-focus', {
  GET: { access: 'user', handler: async () => FOCUS },
});

route('instructor-by-id', 'instructors/{id}', {
  GET: {
    access: 'user',
    handler: async (ctx) => {
      const instructorId = id(ctx);
      const pool = await db();
      const row = (await pool.query(`${INSTRUCTOR} where u.id = $1`, [instructorId])).rows[0];
      if (!row) throw notFound('No such instructor');
      const lessons = await pool.query(`${LESSON_TYPE} where instructor_id = $1 and active order by title`, [instructorId]);
      const hasHours = await pool.query('select 1 from instructor_availability where instructor_id = $1 limit 1', [instructorId]);
      return { ...row, lessonTypes: lessons.rows, sharesAvailability: !!hasHours.rowCount };
    },
  },
});

// ST4: the instructor's open times for one lesson type, from ?from to ?to (ISO), at most 60 days.
// Only the open times: never what fills the rest of their calendar.
route('instructor-open-times', 'instructors/{id}/open-times', {
  GET: {
    access: 'user',
    handler: async (ctx) => {
      const instructorId = id(ctx);
      const typeId = ctx.query.get('lessonTypeId') ?? '';
      const t = (
        await (await db()).query<{ duration_minutes: number }>(
          'select duration_minutes from lesson_types where id = $1 and instructor_id = $2 and active',
          [/^[0-9a-f-]{36}$/i.test(typeId) ? typeId : '00000000-0000-0000-0000-000000000000', instructorId],
        )
      ).rows[0];
      if (!t) throw notFound('No such lesson');
      const from = new Date(ctx.query.get('from') ?? Date.now());
      const to = new Date(ctx.query.get('to') ?? Date.now() + 28 * 86_400_000);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new HttpError(400, 'invalid_request', 'from and to must be dates');
      return { durationMinutes: t.duration_minutes, starts: await openSlots(instructorId, t.duration_minutes, from, to) };
    },
  },
});
