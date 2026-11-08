import { z } from 'zod';
import { db } from '../lib/db.js';
import { HttpError, notFound } from '../lib/errors.js';
import { created, id, route } from '../lib/http.js';
import { cancelLessonAsStudent, requestLesson } from '../lib/lessons.js';
import { deleteOwnNote, insertNote, noteInput, updateOwnNote } from '../lib/notes.js';
import { LESSON, NOTE } from '../lib/shapes.js';

// The student side: every signed-in account is a student.

const MY_INSTRUCTOR = `
  select l.status, l.requested_at as "requestedAt", l.accepted_at as "acceptedAt",
         json_build_object('id', u.id, 'displayName', u.display_name, 'location', p.location, 'photoUpdatedAt', u.photo_updated_at) as instructor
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
      return created(await requestLesson(ctx.user.id, b));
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
      return cancelLessonAsStudent(ctx.user.id, id(ctx));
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
