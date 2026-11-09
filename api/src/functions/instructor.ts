import { z } from 'zod';
import { db } from '../lib/db.js';
import { conflict, notFound } from '../lib/errors.js';
import { created, id, route, type Ctx } from '../lib/http.js';
import { addTimeOff, getAvailability, removeTimeOff, setAvailability, weeklyInput } from '../lib/availability.js';
import { changeLessonAsInstructor, fmtIn } from '../lib/lessons.js';
import { notify } from '../lib/notifications.js';
import { insertNote, noteInput } from '../lib/notes.js';
import { LESSON, LESSON_TYPE, NOTE } from '../lib/shapes.js';

// The instructor portal. Every endpoint here needs the instructor role and an instructor
// session opened with the key (POST /api/portal/instructor).

const PROFILE = `
  select bio, location, city, region, specialties, certifications, coalesce(listed, false) as listed,
         time_zone as "timeZone", updated_at as "updatedAt"
    from instructor_profiles where user_id = $1`;

route('instructor-profile', 'instructor/profile', {
  GET: {
    access: 'instructor',
    handler: async ({ user }) => (await (await db()).query(PROFILE, [user.id])).rows[0] ?? null,
  },
  // listed: show me in the student catalogue (ST1). city and region: where the course is.
  PUT: {
    access: 'instructor',
    handler: async (ctx) => {
      const p = await ctx.body(
        z.object({
          bio: z.string().trim().max(4000).nullable().optional(),
          location: z.string().trim().max(200).nullable().optional(),
          city: z.string().trim().max(100).nullable().optional(),
          region: z.string().trim().max(100).nullable().optional(),
          specialties: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
          certifications: z.string().trim().max(1000).nullable().optional(),
          listed: z.boolean().optional(),
        }),
      );
      const pool = await db();
      await pool.query(
        `insert into instructor_profiles (user_id, bio, location, city, region, specialties, certifications, listed, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, false), now())
         on conflict (user_id) do update
           set bio = excluded.bio, location = excluded.location, city = excluded.city, region = excluded.region,
               specialties = excluded.specialties, certifications = excluded.certifications,
               listed = coalesce($8, instructor_profiles.listed), updated_at = now()`,
        [ctx.user.id, p.bio ?? null, p.location ?? null, p.city ?? null, p.region ?? null, p.specialties ?? [], p.certifications ?? null, p.listed ?? null],
      );
      return (await pool.query(PROFILE, [ctx.user.id])).rows[0];
    },
  },
});

// ST4: weekly teaching hours, in the instructor's time zone, and time off.
route('instructor-availability', 'instructor/availability', {
  GET: {
    access: 'instructor',
    handler: async ({ user }) => getAvailability(user.id),
  },
  // { timeZone, weekly: [{ weekday 0-6, start "09:00", end "17:00" }] } replaces the week.
  PUT: {
    access: 'instructor',
    handler: async (ctx) => setAvailability(ctx.user.id, await ctx.body(weeklyInput)),
  },
});

route('instructor-time-off', 'instructor/time-off', {
  POST: {
    access: 'instructor',
    handler: async (ctx) =>
      addTimeOff(
        ctx.user.id,
        await ctx.body(
          z.object({ startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }), note: z.string().trim().max(200).optional() }),
        ),
      ),
  },
});

route('instructor-time-off-one', 'instructor/time-off/{id}', {
  DELETE: {
    access: 'instructor',
    handler: async (ctx) => removeTimeOff(ctx.user.id, id(ctx)),
  },
});

const lessonType = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).nullable().optional(),
  // L1: the lesson type, e.g. full swing or putting.
  category: z.string().trim().max(60).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(600),
  priceCents: z.number().int().min(0).max(10_000_000).nullable().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).default('USD'),
  active: z.boolean().default(true),
});

route('instructor-lesson-types', 'instructor/lesson-types', {
  GET: {
    access: 'instructor',
    handler: async ({ user }) =>
      (await (await db()).query(`${LESSON_TYPE} where instructor_id = $1 order by active desc, title`, [user.id])).rows,
  },
  POST: {
    access: 'instructor',
    handler: async (ctx) => {
      const t = await ctx.body(lessonType);
      const pool = await db();
      const r = await pool.query<{ id: string }>(
        `insert into lesson_types (instructor_id, title, description, duration_minutes, price_cents, currency, active, category)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [ctx.user.id, t.title, t.description ?? null, t.durationMinutes, t.priceCents ?? null, t.currency, t.active, t.category ?? null],
      );
      return created((await pool.query(`${LESSON_TYPE} where id = $1`, [r.rows[0].id])).rows[0]);
    },
  },
});

route('instructor-lesson-type', 'instructor/lesson-types/{id}', {
  PATCH: {
    access: 'instructor',
    handler: async (ctx) => {
      const t = await ctx.body(lessonType.partial());
      const typeId = id(ctx);
      const pool = await db();
      const r = await pool.query(
        `update lesson_types
            set title = coalesce($3, title),
                description = case when $4::boolean then $5 else description end,
                duration_minutes = coalesce($6, duration_minutes),
                price_cents = case when $7::boolean then $8 else price_cents end,
                currency = coalesce($9, currency),
                active = coalesce($10, active),
                category = case when $11::boolean then $12 else category end,
                updated_at = now()
          where id = $1 and instructor_id = $2`,
        [
          typeId,
          ctx.user.id,
          t.title ?? null,
          t.description !== undefined,
          t.description ?? null,
          t.durationMinutes ?? null,
          t.priceCents !== undefined,
          t.priceCents ?? null,
          t.currency ?? null,
          t.active ?? null,
          t.category !== undefined,
          t.category ?? null,
        ],
      );
      if (!r.rowCount) throw notFound();
      return (await pool.query(`${LESSON_TYPE} where id = $1`, [typeId])).rows[0];
    },
  },
  // Retires the lesson type; past lessons keep pointing at it.
  DELETE: {
    access: 'instructor',
    handler: async (ctx) => {
      const r = await (await db()).query(
        'update lesson_types set active = false, updated_at = now() where id = $1 and instructor_id = $2',
        [id(ctx), ctx.user.id],
      );
      if (!r.rowCount) throw notFound();
    },
  },
});

const STUDENT = `
  select u.id, u.display_name as "displayName", u.photo_updated_at as "photoUpdatedAt", u.email, u.phone, l.status, l.requested_at as "requestedAt",
         l.accepted_at as "acceptedAt", l.shares_history as "sharesHistory",
         (select max(x.scheduled_start) from lessons x
           where x.student_id = u.id and x.instructor_id = l.instructor_id and x.status = 'completed') as "lastLessonAt",
         json_build_object('handicap', p.handicap::float, 'dominantHand', p.dominant_hand,
                           'homeCourse', p.home_course, 'goals', p.goals, 'bio', p.bio) as profile
    from instructor_students l
    join users u on u.id = l.student_id
    left join student_profiles p on p.user_id = u.id
   where l.instructor_id = $1`;

/** The student id from the route, if that student is linked to this instructor. */
async function linkedStudent(ctx: Ctx, activeOnly = true): Promise<string> {
  const studentId = id(ctx, 'studentId');
  const r = await (await db()).query<{ status: string }>(
    'select status from instructor_students where instructor_id = $1 and student_id = $2',
    [ctx.user.id, studentId],
  );
  if (!r.rowCount) throw notFound('No such student');
  if (activeOnly && r.rows[0].status !== 'active') throw conflict('Accept this student first');
  return studentId;
}

route('instructor-students', 'instructor/students', {
  // Students and pending requests. ?status=pending|active filters.
  GET: {
    access: 'instructor',
    handler: async ({ user, query }) => {
      const status = query.get('status');
      const r = await (await db()).query(
        `${STUDENT} and ($2::text is null or l.status = $2) order by l.status desc, u.display_name`,
        [user.id, status === 'pending' || status === 'active' ? status : null],
      );
      return r.rows;
    },
  },
});

route('instructor-student', 'instructor/students/{studentId}', {
  GET: {
    access: 'instructor',
    handler: async (ctx) => {
      const studentId = await linkedStudent(ctx, false);
      return (await (await db()).query(`${STUDENT} and l.student_id = $2`, [ctx.user.id, studentId])).rows[0];
    },
  },
  // Accept a student's request.
  PATCH: {
    access: 'instructor',
    handler: async (ctx) => {
      await ctx.body(z.object({ status: z.literal('active') }));
      const studentId = await linkedStudent(ctx, false);
      const pool = await db();
      const r = await pool.query(
        `update instructor_students set status = 'active', accepted_at = coalesce(accepted_at, now())
          where instructor_id = $1 and student_id = $2 and status = 'pending'`,
        [ctx.user.id, studentId],
      );
      if (r.rowCount) {
        await notify(studentId, {
          kind: 'student',
          title: `${ctx.user.displayName || 'Your instructor'} accepted you as a student`,
          body: 'Their lesson notes now feed your coach.',
          link: '/student/instructor',
        });
      }
      return (await pool.query(`${STUDENT} and l.student_id = $2`, [ctx.user.id, studentId])).rows[0];
    },
  },
  // IN4: decline a request or remove a student, after one confirmation in the app. Access to their
  // notes and messages ends at once; open lessons are cancelled; the student is told and keeps
  // their lesson notes.
  DELETE: {
    access: 'instructor',
    handler: async (ctx) => {
      const studentId = await linkedStudent(ctx, false);
      const pool = await db();
      const was = (
        await pool.query<{ status: string }>('select status from instructor_students where instructor_id = $1 and student_id = $2', [
          ctx.user.id,
          studentId,
        ])
      ).rows[0]?.status;
      await pool.query(
        `update lessons set status = case when status = 'requested' then 'declined' else 'cancelled' end, updated_at = now()
          where instructor_id = $1 and student_id = $2 and status in ('requested', 'scheduled')`,
        [ctx.user.id, studentId],
      );
      await pool.query('delete from instructor_students where instructor_id = $1 and student_id = $2', [ctx.user.id, studentId]);
      await notify(studentId, {
        kind: 'student',
        title: was === 'pending' ? `${ctx.user.displayName} can't take you on right now` : `${ctx.user.displayName} is no longer your instructor`,
        body: was === 'pending' ? 'You can ask another instructor.' : 'Your lesson notes stay with you.',
        link: '/student/instructor',
      });
    },
  },
});

route('instructor-student-notes', 'instructor/students/{studentId}/notes', {
  GET: {
    access: 'instructor',
    handler: async (ctx) => {
      const studentId = await linkedStudent(ctx);
      const lessonId = ctx.query.get('lessonId');
      // IN5: notes from before this instructor only if the student shares their history.
      const r = await (await db()).query(
        `${NOTE}
          join instructor_students l on l.student_id = n.student_id and l.instructor_id = $3
          where n.student_id = $1 and ($2::uuid is null or n.lesson_id = $2)
            and (l.shares_history or n.author_id in ($1, $3)
                 or exists (select 1 from lessons x where x.id = n.lesson_id and x.instructor_id = $3))
          order by n.created_at desc limit 200`,
        [studentId, lessonId || null, ctx.user.id],
      );
      return r.rows;
    },
  },
  POST: {
    access: 'instructor',
    handler: async (ctx) => {
      const studentId = await linkedStudent(ctx);
      return created(await insertNote(studentId, ctx.user.id, await ctx.body(noteInput)));
    },
  },
});

route('instructor-lessons', 'instructor/lessons', {
  // ?status=requested|scheduled|completed|cancelled|declined filters.
  GET: {
    access: 'instructor',
    handler: async ({ user, query }) => {
      const status = query.get('status');
      const r = await (await db()).query(
        `${LESSON} where l.instructor_id = $1 and ($2::text is null or l.status = $2)
          order by coalesce(l.scheduled_start, l.created_at) desc limit 200`,
        [user.id, status || null],
      );
      return r.rows;
    },
  },
  // Book a lesson for one of your students directly.
  POST: {
    access: 'instructor',
    handler: async (ctx) => {
      const b = await ctx.body(
        z.object({
          studentId: z.uuid(),
          lessonTypeId: z.uuid().nullable().optional(),
          scheduledStart: z.iso.datetime({ offset: true }),
          location: z.string().trim().max(200).nullable().optional(),
        }),
      );
      const pool = await db();
      const link = await pool.query(
        `select 1 from instructor_students where instructor_id = $1 and student_id = $2 and status = 'active'`,
        [ctx.user.id, b.studentId],
      );
      if (!link.rowCount) throw notFound('No such student');
      if (b.lessonTypeId) {
        const t = await pool.query('select 1 from lesson_types where id = $1 and instructor_id = $2', [
          b.lessonTypeId,
          ctx.user.id,
        ]);
        if (!t.rowCount) throw notFound('No such lesson type');
      }
      const r = await pool.query<{ id: string }>(
        `insert into lessons (student_id, instructor_id, lesson_type_id, status, scheduled_start, location)
         values ($1, $2, $3, 'scheduled', $4, $5) returning id`,
        [b.studentId, ctx.user.id, b.lessonTypeId ?? null, b.scheduledStart, b.location ?? null],
      );
      const lesson = (await pool.query(`${LESSON} where l.id = $1`, [r.rows[0].id])).rows[0];
      const tz = (await pool.query<{ tz: string | null }>('select time_zone tz from user_settings where user_id = $1', [b.studentId])).rows[0]?.tz;
      await notify(b.studentId, {
        kind: 'lesson',
        title: `${ctx.user.displayName || 'Your instructor'} scheduled a lesson`,
        body: `${lesson.lessonType?.title ?? 'Lesson'}, ${fmtIn(b.scheduledStart, tz)}${b.location ? ` at ${b.location}` : ''}`,
        link: '/student/lessons',
      });
      return created(lesson);
    },
  },
});

route('instructor-lesson', 'instructor/lessons/{id}', {
  GET: {
    access: 'instructor',
    handler: async (ctx) => {
      const r = await (await db()).query(`${LESSON} where l.id = $1 and l.instructor_id = $2`, [id(ctx), ctx.user.id]);
      if (!r.rowCount) throw notFound();
      return r.rows[0];
    },
  },
  // Schedule, reschedule, decline, complete or cancel.
  PATCH: {
    access: 'instructor',
    handler: async (ctx) => {
      const b = await ctx.body(
        z.object({
          status: z.enum(['scheduled', 'completed', 'cancelled', 'declined']),
          scheduledStart: z.iso.datetime({ offset: true }).optional(),
          location: z.string().trim().max(200).nullable().optional(),
        }),
      );
      return changeLessonAsInstructor(ctx.user.id, id(ctx), b);
    },
  },
});
