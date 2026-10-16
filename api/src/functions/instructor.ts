import { z } from 'zod';
import { db } from '../lib/db.js';
import { conflict, HttpError, notFound } from '../lib/errors.js';
import { created, id, route, type Ctx } from '../lib/http.js';
import { insertNote, noteInput } from '../lib/notes.js';
import { LESSON, LESSON_TYPE, NOTE } from '../lib/shapes.js';

// The instructor portal. Every endpoint here needs the instructor role and an instructor
// session opened with the key (POST /api/portal/instructor).

const PROFILE = `
  select bio, location, specialties, certifications, updated_at as "updatedAt"
    from instructor_profiles where user_id = $1`;

route('instructor-profile', 'instructor/profile', {
  GET: {
    access: 'instructor',
    handler: async ({ user }) => (await (await db()).query(PROFILE, [user.id])).rows[0] ?? null,
  },
  PUT: {
    access: 'instructor',
    handler: async (ctx) => {
      const p = await ctx.body(
        z.object({
          bio: z.string().trim().max(4000).nullable().optional(),
          location: z.string().trim().max(200).nullable().optional(),
          specialties: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
          certifications: z.string().trim().max(1000).nullable().optional(),
        }),
      );
      const pool = await db();
      await pool.query(
        `insert into instructor_profiles (user_id, bio, location, specialties, certifications, updated_at)
         values ($1, $2, $3, $4, $5, now())
         on conflict (user_id) do update
           set bio = excluded.bio, location = excluded.location, specialties = excluded.specialties,
               certifications = excluded.certifications, updated_at = now()`,
        [ctx.user.id, p.bio ?? null, p.location ?? null, p.specialties ?? [], p.certifications ?? null],
      );
      return (await pool.query(PROFILE, [ctx.user.id])).rows[0];
    },
  },
});

const lessonType = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).nullable().optional(),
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
        `insert into lesson_types (instructor_id, title, description, duration_minutes, price_cents, currency, active)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [ctx.user.id, t.title, t.description ?? null, t.durationMinutes, t.priceCents ?? null, t.currency, t.active],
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
  select u.id, u.display_name as "displayName", u.email, u.phone, l.status, l.requested_at as "requestedAt",
         l.accepted_at as "acceptedAt",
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
      await pool.query(
        `update instructor_students set status = 'active', accepted_at = coalesce(accepted_at, now())
          where instructor_id = $1 and student_id = $2`,
        [ctx.user.id, studentId],
      );
      return (await pool.query(`${STUDENT} and l.student_id = $2`, [ctx.user.id, studentId])).rows[0];
    },
  },
  // Decline a request or stop teaching a student. Notes and lessons stay with the student.
  DELETE: {
    access: 'instructor',
    handler: async (ctx) => {
      const studentId = await linkedStudent(ctx, false);
      await (await db()).query('delete from instructor_students where instructor_id = $1 and student_id = $2', [
        ctx.user.id,
        studentId,
      ]);
    },
  },
});

route('instructor-student-notes', 'instructor/students/{studentId}/notes', {
  GET: {
    access: 'instructor',
    handler: async (ctx) => {
      const studentId = await linkedStudent(ctx);
      const lessonId = ctx.query.get('lessonId');
      const r = await (await db()).query(
        `${NOTE} where n.student_id = $1 and ($2::uuid is null or n.lesson_id = $2) order by n.created_at desc limit 200`,
        [studentId, lessonId || null],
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
      return created((await pool.query(`${LESSON} where l.id = $1`, [r.rows[0].id])).rows[0]);
    },
  },
});

// Which status an instructor may move a lesson to from each status.
const NEXT: Record<string, string[]> = {
  requested: ['scheduled', 'declined'],
  scheduled: ['scheduled', 'completed', 'cancelled'],
  completed: [],
  cancelled: [],
  declined: [],
};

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
      const lessonId = id(ctx);
      const pool = await db();
      const cur = await pool.query<{ status: string; scheduled_start: Date | null }>(
        'select status, scheduled_start from lessons where id = $1 and instructor_id = $2',
        [lessonId, ctx.user.id],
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
        [lessonId, ctx.user.id, b.status, b.scheduledStart ?? null, b.location !== undefined, b.location ?? null, from],
      );
      return (await pool.query(`${LESSON} where l.id = $1`, [lessonId])).rows[0];
    },
  },
});
