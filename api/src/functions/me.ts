import { z } from 'zod';
import { apply, latestApplication, requestNewKey, withdraw } from '../lib/applications.js';
import { db } from '../lib/db.js';
import { closeInstructorPortal, keyStatus, openInstructorPortal, portalSessionValid } from '../lib/instructor-key.js';
import { created, PORTAL_HEADER, route } from '../lib/http.js';
import { currentTermsVersion } from '../lib/terms.js';
import {
  accountDetails,
  getSettings,
  patchStudentProfile,
  settingsFields,
  STUDENT_PROFILE,
  studentProfileFields,
  updateAccountDetails,
  updateSettings,
} from '../lib/profile.js';

route('me-settings', 'me/settings', {
  GET: {
    access: 'user',
    handler: async ({ user }) => getSettings(user.id),
  },
  // Changes only the settings given.
  PATCH: {
    access: 'user',
    handler: async (ctx) => updateSettings(ctx.user.id, await ctx.body(settingsFields)),
  },
});

route('me', 'me', {
  // The signed-in account. The first call creates it.
  GET: {
    access: 'user',
    handler: async ({ user, req }) => {
      const isInstructor = user.roles.has('instructor');
      const isAdmin = user.roles.has('admin');
      const details = (await (await db()).query<{
        birthday: string | null;
        phone: string | null;
        photo_updated_at: Date | null;
        created_at: Date;
        terms_version: string | null;
        terms_accepted_at: Date | null;
      }>(
        `select to_char(birthday, 'YYYY-MM-DD') as birthday, phone, photo_updated_at, created_at, terms_version, terms_accepted_at
           from users where id = $1`,
        [user.id],
      )).rows[0];
      return {
        id: user.id,
        // The sign-in name. The password lives in the sign-in tenant ("Forgot password?" there).
        email: user.email,
        displayName: user.displayName,
        birthday: details?.birthday ?? null,
        phone: details?.phone ?? null,
        photoUpdatedAt: details?.photo_updated_at ?? null,
        createdAt: details?.created_at,
        // LGL-01: the web app asks for acceptance while accepted differs from current.
        terms: { current: currentTermsVersion(), accepted: details?.terms_version ?? null, acceptedAt: details?.terms_accepted_at ?? null },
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
    handler: async (ctx) => updateAccountDetails(ctx.user.id, await ctx.body(accountDetails)),
  },
});

route('me-student-profile', 'me/student-profile', {
  GET: {
    access: 'user',
    handler: async ({ user }) => (await (await db()).query(STUDENT_PROFILE, [user.id])).rows[0] ?? null,
  },
  // The whole profile: fields left out are cleared.
  PUT: {
    access: 'user',
    handler: async (ctx) => {
      const p = await ctx.body(studentProfileFields);
      return patchStudentProfile(ctx.user.id, {
        handicap: p.handicap ?? null,
        dominantHand: p.dominantHand ?? null,
        homeCourse: p.homeCourse ?? null,
        goals: p.goals ?? null,
        bio: p.bio ?? null,
      });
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
