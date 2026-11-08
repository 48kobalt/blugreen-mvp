import { z } from 'zod';
import { apply, latestApplication, requestNewKey, withdraw } from '../lib/applications.js';
import { db } from '../lib/db.js';
import { closeInstructorPortal, keyStatus, openInstructorPortal, portalSessionValid } from '../lib/instructor-key.js';
import { created, PORTAL_HEADER, route } from '../lib/http.js';

const STUDENT_PROFILE = `
  select handicap::float as handicap, dominant_hand as "dominantHand", home_course as "homeCourse", goals, bio,
         updated_at as "updatedAt"
    from student_profiles where user_id = $1`;

// BluGreen is for adults: a birthday, when given, must be at least 18 years ago.
function isAdult(day: string): boolean {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return false;
  const limit = new Date();
  limit.setUTCFullYear(limit.getUTCFullYear() - 18);
  return d <= limit && d.getUTCFullYear() >= 1900;
}

const accountDetails = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  birthday: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(isAdult, 'Must be a real date at least 18 years ago')
    .nullable()
    .optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+()\-. ]{7,30}$/, 'Digits, spaces and + ( ) - . only')
    .nullable()
    .optional(),
});

route('me', 'me', {
  // The signed-in account. The first call creates it.
  GET: {
    access: 'user',
    handler: async ({ user, req }) => {
      const isInstructor = user.roles.has('instructor');
      const isAdmin = user.roles.has('admin');
      const details = (await (await db()).query<{ birthday: string | null; phone: string | null }>(
        `select to_char(birthday, 'YYYY-MM-DD') as birthday, phone from users where id = $1`,
        [user.id],
      )).rows[0];
      return {
        id: user.id,
        // The sign-in name. The password lives in the sign-in tenant ("Forgot password?" there).
        email: user.email,
        displayName: user.displayName,
        birthday: details?.birthday ?? null,
        phone: details?.phone ?? null,
        roles: [...user.roles].sort(),
        instructorKey: isInstructor ? await keyStatus(user.id) : { issued: false, lockedUntil: null },
        // Admins open the instructor portal without a key.
        instructorPortalOpen:
          isAdmin || (isInstructor && (await portalSessionValid(user.id, req.headers.get(PORTAL_HEADER) ?? undefined))),
        instructorKeyRequired: !isAdmin,
      };
    },
  },
  PATCH: {
    access: 'user',
    handler: async (ctx) => {
      const b = await ctx.body(accountDetails);
      const r = await (await db()).query(
        `update users
            set display_name = coalesce($2, display_name),
                birthday = case when $5 then $3::date else birthday end,
                phone = case when $6 then $4 else phone end
          where id = $1
          returning display_name as "displayName", to_char(birthday, 'YYYY-MM-DD') as birthday, phone`,
        [ctx.user.id, b.displayName ?? null, b.birthday ?? null, b.phone ?? null, b.birthday !== undefined,
         b.phone !== undefined],
      );
      return r.rows[0];
    },
  },
});

const studentProfile = z.object({
  handicap: z.number().min(-10).max(54).nullable().optional(),
  dominantHand: z.enum(['right', 'left']).nullable().optional(),
  homeCourse: z.string().trim().max(200).nullable().optional(),
  goals: z.string().trim().max(2000).nullable().optional(),
  bio: z.string().trim().max(4000).nullable().optional(),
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
        `insert into student_profiles (user_id, handicap, dominant_hand, home_course, goals, bio, updated_at)
         values ($1, $2, $3, $4, $5, $6, now())
         on conflict (user_id) do update
           set handicap = excluded.handicap, dominant_hand = excluded.dominant_hand,
               home_course = excluded.home_course, goals = excluded.goals, bio = excluded.bio, updated_at = now()`,
        [ctx.user.id, p.handicap ?? null, p.dominantHand ?? null, p.homeCourse ?? null, p.goals ?? null, p.bio ?? null],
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

// An instructor who lost or never got their key asks the admin for a new one: a Site Admin
// message (so it is on record in the admin inbox) and an email to the admin.
route('me-instructor-key-request', 'me/instructor-key/request', {
  POST: {
    access: 'user',
    handler: async ({ user }) => requestNewKey(user),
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
