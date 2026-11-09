import { redeemCode } from './access-codes.js';
import { openInvitationId } from './connections.js';
import type { Identity } from './auth.js';
import { config } from './config.js';
import { db, tx } from './db.js';

export type Role = 'student' | 'instructor' | 'admin';

export interface CurrentUser {
  id: string;
  externalId: string;
  email: string | null;
  displayName: string;
  isSeed: boolean;
  roles: Set<Role>;
  /** Why the account may not use BluGreen, e.g. under_18. */
  blockedReason: string | null;
}

interface UserRow {
  id: string;
  external_id: string;
  email: string | null;
  display_name: string;
  is_seed: boolean;
  roles: Role[];
  blocked_reason: string | null;
}

const SELECT_USER = `
  select u.id, u.external_id, u.email, u.display_name, u.is_seed, u.blocked_reason,
         coalesce(array_agg(r.role) filter (where r.role is not null), '{}') as roles
    from users u left join user_roles r on r.user_id = u.id
   where u.external_id = $1
   group by u.id, u.blocked_reason`;

function toUser(r: UserRow): CurrentUser {
  return {
    id: r.id,
    externalId: r.external_id,
    email: r.email,
    displayName: r.display_name,
    isSeed: r.is_seed,
    roles: new Set(r.roles),
    blockedReason: r.blocked_reason,
  };
}

/**
 * Finds the caller's account, creating it on first sign-in. Every account is a student;
 * instructor comes with an instructor key; admin comes from ADMIN_EXTERNAL_IDS. While
 * REQUIRE_ACCESS_CODE is on, a new account needs an unused invite code (accessCode), except
 * for admins and Dev sample accounts; accounts the admin creates already exist.
 */
export async function ensureUser(
  identity: Identity,
  opts: { accessCode?: string; inviteToken?: string } = {},
): Promise<CurrentUser> {
  const pool = await db();
  let row = (await pool.query<UserRow>(SELECT_USER, [identity.externalId])).rows[0];

  if (!row) {
    await tx(async (c) => {
      let userId: string | undefined;
      let claimedSeed = false;

      // Dev: a test login whose email matches a seed account takes that account over.
      if (config().allowsSeed && identity.email) {
        const claimed = await c.query<{ id: string }>(
          `update users set external_id = $1
            where id = (select id from users
                         where is_seed and external_id like 'seed:%' and lower(email) = lower($2)
                         limit 1)
           returning id`,
          [identity.externalId, identity.email],
        );
        userId = claimed.rows[0]?.id;
        claimedSeed = !!userId;
      }

      if (!userId) {
        const inserted = await c.query<{ id: string }>(
          `insert into users (external_id, email, display_name) values ($1, $2, $3)
           on conflict (external_id) do nothing returning id`,
          [identity.externalId, identity.email ?? null, identity.name ?? ''],
        );
        userId = inserted.rows[0]?.id;
        // An instructor's open invitation (IN1) lets a new person in without an invite code.
        const invitationId = userId ? await openInvitationId(c, opts.inviteToken) : null;
        if (invitationId) await c.query('update users set invitation_id = $2 where id = $1', [userId, invitationId]);
        const exempt = claimedSeed || !!invitationId || config().adminExternalIds.includes(identity.externalId);
        if (userId && config().requireAccessCode && !exempt) {
          // Throws (and so rolls back the new account) when the code is missing or not valid.
          const codeId = await redeemCode(c, opts.accessCode, userId);
          await c.query('update users set access_code_id = $2 where id = $1', [userId, codeId]);
        }
      }

      if (userId) {
        await c.query(`insert into user_roles (user_id, role) values ($1, 'student') on conflict do nothing`, [userId]);
        await c.query(`insert into student_profiles (user_id) values ($1) on conflict do nothing`, [userId]);
      }
    });
    row = (await pool.query<UserRow>(SELECT_USER, [identity.externalId])).rows[0];
  }

  const user = toUser(row);

  if (config().adminExternalIds.includes(user.externalId) && !user.roles.has('admin')) {
    await pool.query(`insert into user_roles (user_id, role) values ($1, 'admin') on conflict do nothing`, [user.id]);
    user.roles.add('admin');
  }

  // Fill in what the token knows and the account does not, and note activity (at most every 5 minutes).
  const res = await pool.query<{ email: string | null; display_name: string }>(
    `update users
        set email = coalesce(email, $2),
            display_name = case when display_name = '' then coalesce($3, '') else display_name end,
            last_seen_at = now()
      where id = $1
        and (last_seen_at is null or last_seen_at < now() - interval '5 minutes'
             or (email is null and $2::text is not null)
             or (display_name = '' and coalesce($3, '') <> ''))
      returning email, display_name`,
    [user.id, identity.email ?? null, identity.name ?? null],
  );
  if (res.rows[0]) {
    user.email = res.rows[0].email;
    user.displayName = res.rows[0].display_name;
  }

  return user;
}
