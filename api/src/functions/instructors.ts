import { db } from '../lib/db.js';
import { notFound } from '../lib/errors.js';
import { id, route } from '../lib/http.js';
import { LESSON_TYPE } from '../lib/shapes.js';

// Students find instructors by name. The instructor key is never exposed.

const INSTRUCTOR = `
  select u.id, u.display_name as "displayName", u.photo_updated_at as "photoUpdatedAt", p.bio, p.location, p.specialties, p.certifications
    from users u
    join user_roles r on r.user_id = u.id and r.role = 'instructor'
    left join instructor_profiles p on p.user_id = u.id`;

route('instructors', 'instructors', {
  GET: {
    access: 'user',
    handler: async ({ query, user }) => {
      const q = (query.get('q') ?? '').trim().slice(0, 100);
      const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const r = await (await db()).query(
        `${INSTRUCTOR}
          where u.id <> $1 and (u.display_name ilike $2 or p.location ilike $2)
          order by u.display_name limit 50`,
        [user.id, pattern],
      );
      return r.rows;
    },
  },
});

route('instructor-by-id', 'instructors/{id}', {
  GET: {
    access: 'user',
    handler: async (ctx) => {
      const instructorId = id(ctx);
      const pool = await db();
      const row = (await pool.query(`${INSTRUCTOR} where u.id = $1`, [instructorId])).rows[0];
      if (!row) throw notFound('No such instructor');
      const lessons = await pool.query(
        `${LESSON_TYPE} where instructor_id = $1 and active order by title`,
        [instructorId],
      );
      return { ...row, lessonTypes: lessons.rows };
    },
  },
});
