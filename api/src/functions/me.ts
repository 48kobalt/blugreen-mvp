import { z } from 'zod';
import { apply, latestApplication, withdraw } from '../lib/applications.js';
import { db } from '../lib/db.js';
import { closeInstructorPortal, keyStatus, openInstructorPortal, portalSessionValid } from '../lib/instructor-key.js';
import { created, PORTAL_HEADER, route } from '../lib/http.js';

const STUDENT_PROFILE = `
  select handicap::float as handicap, dominant_hand as "dominantHand", home_course as "homeCourse", goals,
         updated_at as "updatedAt"
    from student_profiles where user_id = $1`;

route('me', 'me', {
  // The signed-in account. The first call creates it.
  GET: {
    access: 'user',
    handler: async ({ user, req }) => {
      const isInstructor = user.roles.has('instructor');
      return {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        roles: [...user.roles].sort(),
        instructorKey: isInstructor ? await keyStatus(user.id) : { issued: false, lockedUntil: null },
        instructorPortalOpen: isInstructor && (await portalSessionValid(user.id, req.headers.get(PORTAL_HEADER) ?? undefined)),
      };
    },
  },
  PATCH: {
    access: 'user',
    handler: async (ctx) => {
      const body = await ctx.body(z.object({ displayName: z.string().trim().min(1).max(100) }));
      await (await db()).query('update users set display_name = $2 where id = $1', [ctx.user.id, body.displayName]);
      return { displayName: body.displayName };
    },
  },
});

const studentProfile = z.object({
  handicap: z.number().min(-10).max(54).nullable().optional(),
  dominantHand: z.enum(['right', 'left']).nullable().optional(),
  homeCourse: z.string().trim().max(200).nullable().optional(),
  goals: z.string().trim().max(2000).nullable().optional(),
});

route('me-student-profile', 'me/student-profile', {
  GET: {
    access: 'user',
    handler: async ({ user }) => (await (await db()).query(STUDENT_PROFILE, [user.id])).rows[0] ?? null,
  },
  PUT: {
    access: 'user',
    handler: async (ctx) => {
      const p = await ctx.body(studentProfile);
      const pool = await db();
      await pool.query(
        `insert into student_profiles (user_id, handicap, dominant_hand, home_course, goals, updated_at)
         values ($1, $2, $3, $4, $5, now())
         on conflict (user_id) do update
           set handicap = excluded.handicap, dominant_hand = excluded.dominant_hand,
               home_course = excluded.home_course, goals = excluded.goals, updated_at = now()`,
        [ctx.user.id, p.handicap ?? null, p.dominantHand ?? null, p.homeCourse ?? null, p.goals ?? null],
      );
      return (await pool.query(STUDENT_PROFILE, [ctx.user.id])).rows[0];
    },
  },
});

// Student to instructor: needs the account's instructor key, once per browser session.
// The client keeps the returned token (sessionStorage) and sends it as X-Portal-Session.
route('portal-instructor', 'portal/instructor', {
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const { key } = await ctx.body(z.object({ key: z.string().trim().max(20) }));
      const session = await openInstructorPortal(ctx.user.id, key);
      return { portalSession: session.token, expiresAt: session.expiresAt };
    },
  },
  // Instructor to student: always allowed.
  DELETE: {
    access: 'user',
    handler: async ({ user }) => {
      await closeInstructorPortal(user.id);
    },
  },
});

// Asking to become an instructor. The admin is emailed and, on approval, the key is emailed here.
route('me-instructor-application', 'me/instructor-application', {
  GET: {
    access: 'user',
    handler: async ({ user }) => latestApplication(user.id),
  },
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const { message } = await ctx.body(z.object({ message: z.string().trim().max(4000).optional() }));
      return created(await apply(ctx.user, message || undefined));
    },
  },
  DELETE: {
    access: 'user',
    handler: async ({ user }) => withdraw(user.id),
  },
});
