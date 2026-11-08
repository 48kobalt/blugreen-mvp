import { emailKey } from './applications.js';
import { config } from './config.js';
import { db, tx } from './db.js';
import { directory, generatePassword, hasDirectory } from './directory.js';
import { sendEmail } from './email.js';
import { conflict, forbidden, HttpError, notFound } from './errors.js';
import { issueKey } from './instructor-key.js';
import { uploads } from './blobs.js';
import { deleteAccountData } from './my-account.js';

// The admin creates, edits and removes accounts (QA feedback, 2026-10-19). An account is two
// things: the sign-in login in the External ID tenant and the BluGreen row here. Both change
// together. Dev sample accounts that no test login has claimed yet have no login.

export const ADMIN_USER = `
  select u.id, u.email, u.display_name as "displayName", u.is_seed as "isSeed",
         u.created_at as "createdAt", u.last_seen_at as "lastSeenAt",
         u.external_id not like 'seed:%' as "hasLogin",
         coalesce((select array_agg(role order by role) from user_roles where user_id = u.id), '{}') as roles,
         case when k.user_id is null or k.revoked_at is not null then null else
           json_build_object('issuedAt', k.issued_at, 'failedAttempts', k.failed_attempts,
                             'lockedUntil', case when k.locked_until > now() then k.locked_until end)
         end as "instructorKey",
         case when cb.id is null then null else json_build_object('id', cb.id, 'displayName', cb.display_name) end as "createdBy",
         case when ac.id is null then null else json_build_object('id', ac.id, 'label', ac.label) end as "accessCode"
    from users u
    left join instructor_keys k on k.user_id = u.id
    left join users cb on cb.id = u.created_by
    left join access_codes ac on ac.id = u.access_code_id`;

export async function adminUser(id: string) {
  const r = await (await db()).query(`${ADMIN_USER} where u.id = $1`, [id]);
  if (!r.rowCount) throw notFound('No such account');
  return r.rows[0];
}

const signInLink = () => config().appBaseUrl || 'the BluGreen site';

export interface NewAccount {
  email: string;
  displayName: string;
  instructor: boolean;
  admin: boolean;
  /** Email the person that their account exists (and their key, for an instructor). */
  notify: boolean;
}

/**
 * Creates the login and the account. No one ever sees the login's password: the person sets
 * their own with "Forgot password?" on the sign-in page.
 */
export async function createAccount(adminId: string, a: NewAccount) {
  const email = a.email.trim().toLowerCase();
  const pool = await db();
  const taken = await pool.query('select 1 from users where lower(email) = $1', [email]);
  if (taken.rowCount) throw conflict('An account with that email already exists');

  const dir = directory();
  let login = await dir.findByEmail(email);
  if (login) {
    const linked = await pool.query('select 1 from users where external_id = $1', [login.id]);
    if (linked.rowCount) throw conflict('That sign-in login already belongs to an account');
  } else {
    login = await dir.create({ email, displayName: a.displayName, password: generatePassword() });
  }

  const { userId, key } = await tx(async (c) => {
    const r = await c.query<{ id: string }>(
      `insert into users (external_id, email, display_name, created_by) values ($1, $2, $3, $4) returning id`,
      [login.id, email, a.displayName, adminId],
    );
    const id = r.rows[0].id;
    await c.query(`insert into user_roles (user_id, role) values ($1, 'student')`, [id]);
    if (a.admin) await c.query(`insert into user_roles (user_id, role) values ($1, 'admin')`, [id]);
    await c.query('insert into student_profiles (user_id) values ($1)', [id]);
    return { userId: id, key: a.instructor ? await issueKey(id, adminId, c) : undefined };
  });

  let welcomeEmailed = false;
  if (a.notify) {
    welcomeEmailed = await sendEmail({
      to: [email],
      subject: 'Your BluGreen AI account is ready',
      text: [
        `Hi ${a.displayName},`,
        '',
        'An account was created for you on BluGreen AI, your personal golf coach.',
        '',
        `1. Go to ${signInLink()} and choose Sign in.`,
        `2. Enter this email address (${email}) and choose "Forgot password?" to set your password.`,
        a.instructor ? '3. Your instructor key arrives in a separate email.' : '',
      ].filter(Boolean).join('\n'),
    });
  }
  const delivery = key ? (a.notify ? await emailKey(userId, key) : { keyEmailed: false, instructorKey: key }) : undefined;
  return { user: await adminUser(userId), welcomeEmailed, ...delivery };
}

export interface AccountChanges {
  displayName?: string;
  email?: string;
  admin?: boolean;
}

export async function updateAccount(adminId: string, userId: string, ch: AccountChanges) {
  const pool = await db();
  const cur = (
    await pool.query<{ external_id: string; email: string | null; display_name: string }>(
      'select external_id, email, display_name from users where id = $1',
      [userId],
    )
  ).rows[0];
  if (!cur) throw notFound('No such account');
  const email = ch.email?.trim().toLowerCase();
  if (email && email !== cur.email) {
    const taken = await pool.query('select 1 from users where lower(email) = $1 and id <> $2', [email, userId]);
    if (taken.rowCount) throw conflict('Another account already uses that email');
  }
  if (ch.admin === false) {
    if (userId === adminId) throw forbidden('You cannot remove your own admin role');
    if (config().adminExternalIds.includes(cur.external_id)) {
      throw forbidden('This account is an admin by configuration (ADMIN_EXTERNAL_IDS)');
    }
  }

  // The login first, so a directory failure leaves the account unchanged.
  const loginChanges = {
    displayName: ch.displayName !== undefined && ch.displayName !== cur.display_name ? ch.displayName : undefined,
    email: email && email !== cur.email ? email : undefined,
  };
  if (!cur.external_id.startsWith('seed:') && (loginChanges.displayName || loginChanges.email)) {
    if (hasDirectory()) await directory().update(cur.external_id, loginChanges);
    else if (loginChanges.email) directory(); // throws: an email change must reach the login
  }

  await tx(async (c) => {
    await c.query(
      'update users set display_name = coalesce($2, display_name), email = coalesce($3, email) where id = $1',
      [userId, ch.displayName ?? null, email ?? null],
    );
    if (ch.admin === true) await c.query(`insert into user_roles (user_id, role) values ($1, 'admin') on conflict do nothing`, [userId]);
    if (ch.admin === false) await c.query(`delete from user_roles where user_id = $1 and role = 'admin'`, [userId]);
  });
  return adminUser(userId);
}

/**
 * Removes the account and everything that belongs only to it, and by default its sign-in login.
 * Messages they sent stay with the other person, without a name.
 */
export async function deleteAccount(adminId: string, userId: string, opts: { removeLogin: boolean }) {
  if (userId === adminId) throw forbidden('You cannot remove your own account here');
  const pool = await db();
  const cur = (await pool.query<{ external_id: string }>('select external_id from users where id = $1', [userId])).rows[0];
  if (!cur) throw notFound('No such account');
  if (config().adminExternalIds.includes(cur.external_id)) {
    throw forbidden('This account is an admin by configuration (ADMIN_EXTERNAL_IDS)');
  }
  let loginRemoved = false;
  if (opts.removeLogin && !cur.external_id.startsWith('seed:')) {
    if (!hasDirectory()) {
      throw new HttpError(503, 'directory_not_configured', 'Account management is not set up, so the login cannot be removed. Untick "Also remove their login" to remove only the BluGreen account.');
    }
    await directory().remove(cur.external_id);
    loginRemoved = true;
  }
  await uploads().remove(`photos/${userId}`).catch(() => {});
  // The same as deleting one's own account: an instructor's students keep their lessons (A5).
  await tx((c) => deleteAccountData(c, userId));
  return { removed: true, loginRemoved };
}
