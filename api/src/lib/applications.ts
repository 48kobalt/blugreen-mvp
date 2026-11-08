import { config } from './config.js';
import { db, tx } from './db.js';
import { sendEmail } from './email.js';
import { conflict, notFound } from './errors.js';
import { issueKey } from './instructor-key.js';
import { send, SITE_ADMIN } from './messages.js';
import type { CurrentUser } from './users.js';

// Becoming an instructor: the account applies, the admin is emailed, and on approval the
// account gets an instructor key by email. The admin sees the key only if that email fails.

const APPLICATION = `
  select a.id, a.status, a.message, a.created_at as "createdAt", a.decided_at as "decidedAt",
         a.decision_note as "decisionNote", a.admin_notified as "adminNotified",
         json_build_object('id', u.id, 'displayName', u.display_name, 'email', u.email) as applicant
    from instructor_applications a
    join users u on u.id = a.user_id`;

const link = (path: string) => (config().appBaseUrl ? `${config().appBaseUrl}${path}` : '');

async function adminRecipients(): Promise<string[]> {
  const configured = config().adminNotifyEmails;
  if (configured.length) return configured;
  const r = await (await db()).query<{ email: string }>(
    `select distinct u.email from users u join user_roles r on r.user_id = u.id and r.role = 'admin'
      where u.email is not null`,
  );
  return r.rows.map((x) => x.email);
}

export async function apply(user: CurrentUser, message: string | undefined) {
  if (user.roles.has('instructor')) throw conflict('This account is already an instructor');
  const pool = await db();
  let id: string;
  try {
    const r = await pool.query<{ id: string }>(
      'insert into instructor_applications (user_id, message) values ($1, $2) returning id',
      [user.id, message ?? null],
    );
    id = r.rows[0].id;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('You already have an application waiting');
    throw err;
  }

  const who = user.displayName || user.email || 'Someone';
  const notified = await sendEmail({
    to: await adminRecipients(),
    subject: `BluGreen: ${who} wants to be an instructor`,
    text: [
      `${who}${user.email ? ` (${user.email})` : ''} asked to become a BluGreen instructor.`,
      '',
      message ? `What they said:\n${message}` : 'They did not add a message.',
      '',
      link('/admin/instructor-applications')
        ? `Approve or decline: ${link('/admin/instructor-applications')}`
        : 'Approve or decline it on the admin screen.',
      '',
      `Environment: ${config().env}`,
    ].join('\n'),
  });
  if (notified) await pool.query('update instructor_applications set admin_notified = true where id = $1', [id]);

  return (await pool.query(`${APPLICATION} where a.id = $1`, [id])).rows[0];
}

export async function latestApplication(userId: string) {
  const r = await (await db()).query(`${APPLICATION} where a.user_id = $1 order by a.created_at desc limit 1`, [userId]);
  return r.rows[0] ?? null;
}

export async function withdraw(userId: string): Promise<void> {
  const r = await (await db()).query(
    `update instructor_applications set status = 'withdrawn', decided_at = now()
      where user_id = $1 and status = 'pending'`,
    [userId],
  );
  if (!r.rowCount) throw notFound('No application is waiting');
}

export async function listApplications(status: string | null) {
  const r = await (await db()).query(
    `${APPLICATION} where ($1::text is null or a.status = $1) order by a.created_at desc limit 200`,
    [status],
  );
  return r.rows;
}

/**
 * Emails a new key to the account, and returns it so the admin can copy it once and pass it on
 * another way if the email is slow or lands in junk (QA feedback, 2026-10-19). It is never
 * stored or shown again.
 */
export async function emailKey(userId: string, key: string): Promise<{ keyEmailed: boolean; instructorKey: string }> {
  const u = (
    await (await db()).query<{ email: string | null; display_name: string }>(
      'select email, display_name from users where id = $1',
      [userId],
    )
  ).rows[0];
  const emailed =
    !!u?.email &&
    (await sendEmail({
      to: [u.email],
      subject: 'Your BluGreen instructor key',
      text: [
        `Hi ${u.display_name || 'there'},`,
        '',
        'You can now use the BluGreen instructor portal.',
        '',
        `Your instructor key: ${key}`,
        '',
        'In the app, choose "Switch to instructor" and enter this key. Keep it private: it is',
        'tied to your account, and five wrong tries lock it for 15 minutes.',
        link('/') ? `\n${link('/')}` : '',
      ].join('\n'),
    }));
  return { keyEmailed: emailed, instructorKey: key };
}

/**
 * An instructor asks for a new key: a message to Site Admin, which the admin inbox shows, and
 * an email to the admin. At most one request every 10 minutes.
 */
export async function requestNewKey(user: CurrentUser): Promise<{ requested: boolean }> {
  if (!user.roles.has('instructor')) throw conflict('Only instructors have an instructor key');
  const body = 'Please send me a new instructor key. (Sent from the instructor key screen.)';
  const pool = await db();
  const recent = await pool.query(
    `select 1 from messages where sender_id = $1 and to_site_admin and body = $2 and created_at > now() - interval '10 minutes'`,
    [user.id, body],
  );
  if (recent.rowCount) return { requested: true };
  await send(user.id, SITE_ADMIN, body);
  const who = user.displayName || user.email || 'An instructor';
  await sendEmail({
    to: await adminRecipients(),
    subject: `BluGreen: ${who} needs a new instructor key`,
    text: [
      `${who}${user.email ? ` (${user.email})` : ''} asked for a new instructor key.`,
      '',
      link('/admin/users') ? `Reset it here: ${link('/admin/users')}` : 'Reset it on the admin screen (People & keys).',
      '',
      `Environment: ${config().env}`,
    ].join('\n'),
  });
  return { requested: true };
}

/** Admin: issue or reset an account's key and email it to them. */
export async function issueAndSendKey(userId: string, adminId: string) {
  const key = await issueKey(userId, adminId);
  return emailKey(userId, key);
}

export async function approve(applicationId: string, adminId: string) {
  const { userId, key } = await tx(async (c) => {
    const r = await c.query<{ user_id: string; status: string }>(
      'select user_id, status from instructor_applications where id = $1 for update',
      [applicationId],
    );
    const a = r.rows[0];
    if (!a) throw notFound('No such application');
    if (a.status !== 'pending') throw conflict(`This application is already ${a.status}`);
    await c.query(
      `update instructor_applications set status = 'approved', decided_by = $2, decided_at = now() where id = $1`,
      [applicationId, adminId],
    );
    return { userId: a.user_id, key: await issueKey(a.user_id, adminId, c) };
  });
  const delivery = await emailKey(userId, key);
  const application = (await (await db()).query(`${APPLICATION} where a.id = $1`, [applicationId])).rows[0];
  return { application, ...delivery };
}

export async function reject(applicationId: string, adminId: string, note: string | undefined) {
  const pool = await db();
  const r = await pool.query<{ user_id: string }>(
    `update instructor_applications set status = 'rejected', decided_by = $2, decided_at = now(), decision_note = $3
      where id = $1 and status = 'pending' returning user_id`,
    [applicationId, adminId, note ?? null],
  );
  if (!r.rowCount) {
    const exists = await pool.query('select status from instructor_applications where id = $1', [applicationId]);
    if (!exists.rowCount) throw notFound('No such application');
    throw conflict(`This application is already ${exists.rows[0].status}`);
  }
  const u = (await pool.query<{ email: string | null }>('select email from users where id = $1', [r.rows[0].user_id]))
    .rows[0];
  if (u?.email) {
    await sendEmail({
      to: [u.email],
      subject: 'Your BluGreen instructor application',
      text: [
        'Thanks for applying to teach on BluGreen. Your application was not approved this time.',
        note ? `\nNote from BluGreen:\n${note}` : '',
        '\nYou can keep using BluGreen as a student, and apply again later.',
      ].join('\n'),
    });
  }
  return (await pool.query(`${APPLICATION} where a.id = $1`, [applicationId])).rows[0];
}
