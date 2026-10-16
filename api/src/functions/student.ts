import { z } from 'zod';
import { db } from '../lib/db.js';
import { conflict, HttpError, notFound } from '../lib/errors.js';
import { created, id, route } from '../lib/http.js';
import { deleteOwnNote, insertNote, noteInput, updateOwnNote } from '../lib/notes.js';
import { LESSON, NOTE } from '../lib/shapes.js';

// The student side: every signed-in account is a student.

const MY_INSTRUCTOR = `
  select l.status, l.requested_at as "requestedAt", l.accepted_at as "acceptedAt",
         json_build_object('id', u.id, 'displayName', u.display_name, 'location', p.location) as instructor
    from instructor_students l
    join users u on u.id = l.instructor_id
    left join instructor_profiles p on p.user_id = u.id
   where l.student_id = $1`;

route('me-instructor', 'me/instructor', {
  GET: {
    access: 'user',
    handler: async ({ user }) => (await (await db()).query(MY_INSTRUCTOR, [user.id])).rows[0] ?? null,
  },
  // Ask an instructor to take you on. Replaces any earlier request or instructor.
  PUT: {
    access: 'user',
    handler: async (ctx) => {
      const { instructorId } = await ctx.body(z.object({ instructorId: z.uuid() }));
      if (instructorId === ctx.user.id) throw new HttpError(400, 'invalid_request', 'You cannot be your own instructor');
      const pool = await db();
      const isInstructor = await pool.query(`select 1 from user_roles where user_id = $1 and role = 'instructor'`, [
        instructorId,
      ]);
      if (!isInstructor.rowCount) throw notFound('No such instructor');
      await pool.query(
        `insert into instructor_students (student_id, instructor_id, status) values ($1, $2, 'pending')
         on conflict (student_id) do update
           set instructor_id = excluded.instructor_id, status = 'pending', requested_at = now(), accepted_at = null
           where instructor_students.instructor_id <> excluded.instructor_id`,
        [ctx.user.id, instructorId],
      );
      return (await pool.query(MY_INSTRUCTOR, [ctx.user.id])).rows[0];
    },
  },
  DELETE: {
    access: 'user',
    handler: async ({ user }) => {
      await (await db()).query('delete from instructor_students where student_id = $1', [user.id]);
    },
  },
});

route('me-lessons', 'me/lessons', {
  GET: {
    access: 'user',
    handler: async ({ user }) =>
      (await (await db()).query(`${LESSON} where l.student_id = $1 order by l.created_at desc limit 200`, [user.id]))
        .rows,
  },
  // Request a lesson from your instructor's catalogue.
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const b = await ctx.body(
        z.object({
          lessonTypeId: z.uuid(),
          preferredTimes: z.string().trim().max(500).optional(),
          note: z.string().trim().max(2000).optional(),
        }),
      );
      const pool = await db();
      const t = await pool.query<{ instructor_id: string }>(
        `select t.instructor_id from lesson_types t
           join instructor_students l on l.instructor_id = t.instructor_id and l.student_id = $2 and l.status = 'active'
          where t.id = $1 and t.active`,
        [b.lessonTypeId, ctx.user.id],
      );
      if (!t.rowCount) throw notFound('That lesson is not offered by your instructor');
      const r = await pool.query<{ id: string }>(
        `insert into lessons (student_id, instructor_id, lesson_type_id, status, request_note, preferred_times)
         values ($1, $2, $3, 'requested', $4, $5) returning id`,
        [ctx.user.id, t.rows[0].instructor_id, b.lessonTypeId, b.note ?? null, b.preferredTimes ?? null],
      );
      return created((await pool.query(`${LESSON} where l.id = $1`, [r.rows[0].id])).rows[0]);
    },
  },
});

route('me-lesson', 'me/lessons/{id}', {
  GET: {
    access: 'user',
    handler: async (ctx) => {
      const r = await (await db()).query(`${LESSON} where l.id = $1 and l.student_id = $2`, [id(ctx), ctx.user.id]);
      if (!r.rowCount) throw notFound();
      return r.rows[0];
    },
  },
  // Students can only cancel.
  PATCH: {
    access: 'user',
    handler: async (ctx) => {
      await ctx.body(z.object({ status: z.literal('cancelled') }));
      const lessonId = id(ctx);
      const pool = await db();
      const r = await pool.query(
        `update lessons set status = 'cancelled', updated_at = now()
          where id = $1 and student_id = $2 and status in ('requested', 'scheduled')`,
        [lessonId, ctx.user.id],
      );
      if (!r.rowCount) {
        const exists = await pool.query('select 1 from lessons where id = $1 and student_id = $2', [lessonId, ctx.user.id]);
        if (!exists.rowCount) throw notFound();
        throw conflict('Only requested or scheduled lessons can be cancelled');
      }
      return (await pool.query(`${LESSON} where l.id = $1`, [lessonId])).rows[0];
    },
  },
});

route('me-notes', 'me/notes', {
  // My notes, from me and my instructor. ?lessonId= filters to one lesson.
  GET: {
    access: 'user',
    handler: async ({ user, query }) => {
      const lessonId = query.get('lessonId');
      const r = await (await db()).query(
        `${NOTE} where n.student_id = $1 and ($2::uuid is null or n.lesson_id = $2) order by n.created_at desc limit 200`,
        [user.id, lessonId || null],
      );
      return r.rows;
    },
  },
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const b = await ctx.body(noteInput);
      return created(await insertNote(ctx.user.id, ctx.user.id, b));
    },
  },
});

route('me-note', 'me/notes/{id}', {
  PATCH: {
    access: 'user',
    handler: async (ctx) => {
      const b = await ctx.body(z.object({ body: z.string().trim().min(1).max(20000) }));
      return updateOwnNote(id(ctx), ctx.user.id, b.body);
    },
  },
  DELETE: {
    access: 'user',
    handler: async (ctx) => deleteOwnNote(id(ctx), ctx.user.id),
  },
});
