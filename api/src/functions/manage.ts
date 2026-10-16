import { z } from 'zod';
import { config } from '../lib/config.js';
import { db } from '../lib/db.js';
import { id, route } from '../lib/http.js';
import { approve, issueAndSendKey, listApplications, reject } from '../lib/applications.js';
import { revokeKey, unlockKey } from '../lib/instructor-key.js';
import { seed } from '../lib/seed.js';

// Admin endpoints for Ken's admin screen. ("manage", because Azure Functions reserves
// routes that start with "admin".)

route('manage-users', 'manage/users', {
  // ?q= searches name and email.
  GET: {
    access: 'admin',
    handler: async ({ query }) => {
      const q = (query.get('q') ?? '').trim().slice(0, 100);
      const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const r = await (await db()).query(
        `select u.id, u.email, u.display_name as "displayName", u.is_seed as "isSeed",
                u.created_at as "createdAt", u.last_seen_at as "lastSeenAt",
                coalesce((select array_agg(role order by role) from user_roles where user_id = u.id), '{}') as roles,
                case when k.user_id is null or k.revoked_at is not null then null else
                  json_build_object('issuedAt', k.issued_at, 'failedAttempts', k.failed_attempts,
                                    'lockedUntil', case when k.locked_until > now() then k.locked_until end)
                end as "instructorKey"
           from users u
           left join instructor_keys k on k.user_id = u.id
          where u.display_name ilike $1 or u.email ilike $1
          order by u.created_at desc limit 200`,
        [pattern],
      );
      return r.rows;
    },
  },
});

route('manage-instructor-key', 'manage/users/{id}/instructor-key', {
  // Issue or reset: makes the account an instructor and emails it the new key. The response
  // carries the key only if that email could not be sent.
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

// Dev only: load the sample data, or with { "reset": true } delete and reload it.
route('manage-seed', 'manage/seed', {
  POST: {
    access: 'admin',
    handler: async (ctx) => {
      const { reset } = await ctx.body(z.object({ reset: z.boolean().default(false) }));
      return { env: config().env, ...(await seed({ reset, actorId: ctx.user.id })) };
    },
  },
});
