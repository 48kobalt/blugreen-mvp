import { z } from 'zod';
import { createCode, listCodes, revokeCode } from '../lib/access-codes.js';
import { ADMIN_USER, createAccount, deleteAccount, updateAccount } from '../lib/accounts.js';
import { approve, issueAndSendKey, listApplications, reject } from '../lib/applications.js';
import { config } from '../lib/config.js';
import { db } from '../lib/db.js';
import { hasDirectory } from '../lib/directory.js';
import { created, id, route } from '../lib/http.js';
import { revokeKey, unlockKey } from '../lib/instructor-key.js';
import { seed } from '../lib/seed.js';
import { listTestLogins, provisionTestLogins, resetTestPassword, testLoginIds } from '../lib/test-logins.js';

// Admin endpoints for Ken's admin screen. ("manage", because Azure Functions reserves
// routes that start with "admin".)

const email = z.email().trim().max(254);
const displayName = z.string().trim().min(1).max(100);

route('manage-users', 'manage/users', {
  // ?q= searches name and email.
  GET: {
    access: 'admin',
    handler: async ({ query }) => {
      const q = (query.get('q') ?? '').trim().slice(0, 100);
      const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const r = await (await db()).query(
        `${ADMIN_USER} where u.display_name ilike $1 or u.email ilike $1 order by u.created_at desc limit 200`,
        [pattern],
      );
      return r.rows;
    },
  },
  // Create an account and its sign-in login. { email, displayName, instructor, admin, notify }
  POST: {
    access: 'admin',
    handler: async (ctx) => {
      const b = await ctx.body(
        z.object({
          email,
          displayName,
          instructor: z.boolean().default(false),
          admin: z.boolean().default(false),
          notify: z.boolean().default(true),
        }),
      );
      return created(await createAccount(ctx.user.id, b));
    },
  },
});

route('manage-user', 'manage/users/{id}', {
  // { displayName?, email?, admin? }
  PATCH: {
    access: 'admin',
    handler: async (ctx) => {
      const b = await ctx.body(z.object({ displayName: displayName.optional(), email: email.optional(), admin: z.boolean().optional() }));
      return updateAccount(ctx.user.id, id(ctx), b);
    },
  },
  // ?keepLogin=true removes only the BluGreen account and leaves the sign-in login.
  DELETE: {
    access: 'admin',
    handler: async (ctx) => deleteAccount(ctx.user.id, id(ctx), { removeLogin: ctx.query.get('keepLogin') !== 'true' }),
  },
});

route('manage-instructor-key', 'manage/users/{id}/instructor-key', {
  // Issue or reset: makes the account an instructor, emails it the new key, and returns the key
  // once so the admin can copy it.
  POST: {
    access: 'admin',
    handler: async (ctx) => issueAndSendKey(id(ctx), ctx.user.id),
  },
  DELETE: {
    access: 'admin',
    handler: async (ctx) => revokeKey(id(ctx), ctx.user.id),
  },
});

route('manage-instructor-key-unlock', 'manage/users/{id}/instructor-key/unlock', {
  POST: {
    access: 'admin',
    handler: async (ctx) => unlockKey(id(ctx), ctx.user.id),
  },
});

route('manage-instructor-applications', 'manage/instructor-applications', {
  // ?status=pending (the default) | approved | rejected | withdrawn | all
  GET: {
    access: 'admin',
    handler: async ({ query }) => {
      const status = query.get('status') ?? 'pending';
      return listApplications(status === 'all' ? null : status);
    },
  },
});

route('manage-instructor-application-approve', 'manage/instructor-applications/{id}/approve', {
  POST: {
    access: 'admin',
    handler: async (ctx) => approve(id(ctx), ctx.user.id),
  },
});

route('manage-instructor-application-reject', 'manage/instructor-applications/{id}/reject', {
  POST: {
    access: 'admin',
    handler: async (ctx) => {
      const { note } = await ctx.body(z.object({ note: z.string().trim().max(2000).optional() }));
      return reject(id(ctx), ctx.user.id, note || undefined);
    },
  },
});

// Invite codes: one per person, each opens one sign-up.
route('manage-access-codes', 'manage/access-codes', {
  GET: {
    access: 'admin',
    handler: async () => ({ required: config().requireAccessCode, codes: await listCodes() }),
  },
  // { label, expiresInDays? }
  POST: {
    access: 'admin',
    handler: async (ctx) => {
      const b = await ctx.body(
        z.object({ label: z.string().trim().max(200).default(''), expiresInDays: z.number().int().min(1).max(365).optional() }),
      );
      return created(await createCode(b.label, ctx.user.id, b.expiresInDays));
    },
  },
});

route('manage-access-code', 'manage/access-codes/{id}', {
  // Revokes an unused code.
  DELETE: {
    access: 'admin',
    handler: async (ctx) => revokeCode(id(ctx)),
  },
});

// Dev only: the sample people's sign-in logins, with their passwords, for QA.
route('manage-test-logins', 'manage/test-logins', {
  GET: {
    access: 'admin',
    handler: async () => ({ directoryConfigured: hasDirectory(), people: await listTestLogins() }),
  },
  // Creates missing logins and links them to the sample accounts.
  POST: {
    access: 'admin',
    handler: async () => ({ directoryConfigured: true, people: await provisionTestLogins() }),
  },
});

route('manage-test-login-password', 'manage/test-logins/{key}/password', {
  POST: {
    access: 'admin',
    handler: async (ctx) => ({ directoryConfigured: true, people: await resetTestPassword(ctx.params.key ?? '') }),
  },
});

// Dev only: load the sample data, or with { "reset": true } delete and reload it.
route('manage-seed', 'manage/seed', {
  POST: {
    access: 'admin',
    handler: async (ctx) => {
      const { reset } = await ctx.body(z.object({ reset: z.boolean().default(false) }));
      const logins = hasDirectory() ? await testLoginIds() : {};
      return { env: config().env, ...(await seed({ reset, actorId: ctx.user.id, logins })) };
    },
  },
});
