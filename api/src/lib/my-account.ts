import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type pg from 'pg';
import { uploads } from './blobs.js';
import { config } from './config.js';
import { db, tx } from './db.js';
import { directory, hasDirectory } from './directory.js';
import { sendEmail } from './email.js';
import { conflict, forbidden, HttpError, notFound } from './errors.js';
import { isAdult } from './profile.js';
import type { CurrentUser } from './users.js';

// The person's own account: age check (A2), photo (P1), sign-in email (P2), and deleting the
// account (A5).

// --- A2: adults only ------------------------------------------------------------------------

/**
 * Records the birthday a new account must give. Under 18 blocks the account: BluGreen is for
 * adults in this phase. Returns whether it was accepted.
 */
export async function confirmAge(userId: string, birthday: string): Promise<{ accepted: boolean }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday) || Number.isNaN(Date.parse(birthday)) || +birthday.slice(0, 4) < 1900) {
    throw new HttpError(400, 'invalid_request', 'Enter a real date of birth');
  }
  const pool = await db();
  if (!isAdult(birthday)) {
    await pool.query(`update users set blocked_reason = 'under_18' where id = $1`, [userId]);
    return { accepted: false };
  }
  await pool.query('update users set birthday = $2 where id = $1', [userId, birthday]);
  return { accepted: true };
}

// --- P1: photo ------------------------------------------------------------------------------

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO = 2 * 1024 * 1024;
const photoPath = (userId: string) => `photos/${userId}`;

export async function setPhoto(userId: string, data: Buffer, contentType: string) {
  if (!PHOTO_TYPES.includes(contentType)) throw new HttpError(415, 'unsupported_type', 'Use a JPEG, PNG or WebP image');
  if (!data.length) throw new HttpError(400, 'invalid_request', 'The photo is empty');
  if (data.length > MAX_PHOTO) throw new HttpError(413, 'too_large', 'The photo must be 2 MB or smaller');
  await uploads().put(photoPath(userId), data, contentType);
  const r = await (await db()).query<{ photoUpdatedAt: string }>(
    `update users set photo_updated_at = now() where id = $1 returning photo_updated_at as "photoUpdatedAt"`,
    [userId],
  );
  return r.rows[0];
}

export async function removePhoto(userId: string): Promise<void> {
  await uploads().remove(photoPath(userId));
  await (await db()).query('update users set photo_updated_at = null where id = $1', [userId]);
}

/**
 * Someone's photo, if the viewer may see it: their own; an instructor's (instructors are listed
 * to students); or a student's, to that student's instructor. Admins see all.
 */
export async function getPhoto(viewer: CurrentUser, userId: string) {
  if (viewer.id !== userId && !viewer.roles.has('admin')) {
    const r = await (await db()).query(
      `select 1 where exists (select 1 from user_roles where user_id = $2 and role = 'instructor')
                   or exists (select 1 from instructor_students where student_id = $2 and instructor_id = $1)`,
      [viewer.id, userId],
    );
    if (!r.rowCount) throw notFound();
  }
  const blob = await uploads().get(photoPath(userId));
  if (!blob) throw notFound();
  return blob;
}

// --- P2: sign-in email ----------------------------------------------------------------------

const sha = (s: string) => createHash('sha256').update(s).digest();

const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/**
 * Sends one code to the new address and another to the current address (SEC-02: ASVS V7.5.1).
 * The change happens only when both codes come back, so a stolen access token alone cannot move
 * the sign-in to an address someone else controls. Someone who lost their old mailbox asks an
 * admin, who can change it from Admin > People.
 */
export async function startEmailChange(user: CurrentUser, newEmail: string) {
  const email = newEmail.trim().toLowerCase();
  if (email === user.email) throw new HttpError(400, 'invalid_request', 'That is already your email');
  if (user.externalId.startsWith('seed:')) throw forbidden('This sample account has no sign-in login');
  if (!user.email) {
    throw new HttpError(409, 'no_current_email', 'Your account has no current email to confirm with. Ask a BluGreen admin to change it.');
  }
  if (!hasDirectory()) directory(); // 503 with the reason
  const pool = await db();
  const taken = await pool.query('select 1 from users where lower(email) = $1 and id <> $2', [email, user.id]);
  if (taken.rowCount || (await directory().findByEmail(email))) throw conflict('Another account already uses that email');
  const code = newCode();
  const currentCode = newCode();
  await pool.query(
    `insert into email_changes (user_id, new_email, code_hash, current_code_hash, expires_at)
     values ($1, $2, $3, $4, now() + interval '15 minutes')
     on conflict (user_id) do update set new_email = excluded.new_email, code_hash = excluded.code_hash,
       current_code_hash = excluded.current_code_hash, attempts = 0, expires_at = excluded.expires_at, created_at = now()`,
    [user.id, email, sha(code).toString('hex'), sha(currentCode).toString('hex')],
  );
  const toCurrent = await sendEmail({
    to: [user.email],
    subject: 'Confirm your BluGreen AI email change',
    text: [
      `Someone asked to change your BluGreen AI sign-in email to ${email}.`,
      '',
      `Code for your current address: ${currentCode}`,
      '',
      'Enter it in BluGreen AI within 15 minutes, along with the code sent to the new address.',
      "If you didn't ask for this, don't share this code, and change your password.",
    ].join('\n'),
  });
  if (!toCurrent) throw new HttpError(502, 'email_failed', 'We could not send the code to your current email. Try again later.');
  const sent = await sendEmail({
    to: [email],
    subject: 'Your BluGreen AI email change code',
    text: [
      `Your code: ${code}`,
      '',
      'Enter it in BluGreen AI within 15 minutes to make this your sign-in email.',
      "If you didn't ask for this, ignore this email.",
    ].join('\n'),
  });
  if (!sent) throw new HttpError(502, 'email_failed', 'We could not send the code. Check the address and try again.');
  return { sentTo: email, currentSentTo: user.email };
}

const codeMatches = (code: string, hash: string | null) =>
  !!hash && /^\d{6}$/.test(code.trim()) && timingSafeEqual(sha(code.trim()), Buffer.from(hash, 'hex'));

/**
 * Checks both codes (new address and current address) and changes the email on the login and
 * the account; tells the old address.
 */
export async function confirmEmailChange(user: CurrentUser, code: string, currentCode: string) {
  const pool = await db();
  const row = (
    await pool.query<{ new_email: string; code_hash: string; current_code_hash: string | null; attempts: number; expired: boolean }>(
      `select new_email, code_hash, current_code_hash, attempts, expires_at < now() as expired from email_changes where user_id = $1`,
      [user.id],
    )
  ).rows[0];
  if (!row || row.expired) throw new HttpError(410, 'code_expired', 'That code expired. Ask for a new one.');
  if (row.attempts >= 5) throw new HttpError(423, 'too_many_attempts', 'Too many wrong codes. Ask for a new one.');
  // A row from before SEC-02 has no current-address code; it can't be confirmed.
  const ok = codeMatches(code, row.code_hash) && codeMatches(currentCode, row.current_code_hash);
  if (!ok) {
    await pool.query('update email_changes set attempts = attempts + 1 where user_id = $1', [user.id]);
    throw new HttpError(400, 'wrong_code', 'One of the codes is not right.');
  }
  const old = user.email;
  await directory().update(user.externalId, { email: row.new_email });
  await tx(async (c) => {
    await c.query('update users set email = $2 where id = $1', [user.id, row.new_email]);
    await c.query('delete from email_changes where user_id = $1', [user.id]);
  });
  if (old) {
    await sendEmail({
      to: [old],
      subject: 'Your BluGreen AI sign-in email was changed',
      text: [
        `The sign-in email for your BluGreen AI account was changed to ${row.new_email}.`,
        'You can no longer sign in with this address.',
        '',
        "If you didn't do this, reply to this email or contact BluGreen right away.",
      ].join('\n'),
    });
  }
  return { email: row.new_email };
}

// --- A5: deleting an account ----------------------------------------------------------------

/**
 * Deletes everything that is only theirs. A student's notes, lessons and recordings go with them.
 * An instructor's students keep their lessons and lesson notes, labeled with the former
 * instructor's name. Messages they sent stay with the other person, without a name.
 */
export async function deleteAccountData(c: pg.PoolClient, userId: string): Promise<void> {
  await c.query(
    `update lessons l
        set former_instructor = u.display_name,
            former_lesson_title = coalesce(l.former_lesson_title, (select title from lesson_types where id = l.lesson_type_id))
       from users u
      where u.id = $1 and l.instructor_id = $1 and l.student_id <> $1`,
    [userId],
  );
  await c.query(
    `update golf_notes n set former_author = u.display_name
       from users u where u.id = $1 and n.author_id = $1 and n.student_id <> $1`,
    [userId],
  );
  await c.query('delete from users where id = $1', [userId]);
}

/** The person deletes their own account: login first, so sign-in stops at once. */
export async function deleteOwnAccount(user: CurrentUser) {
  if (config().adminExternalIds.includes(user.externalId)) {
    throw forbidden('This account is an admin by configuration (ADMIN_EXTERNAL_IDS) and cannot be deleted here');
  }
  if (!user.externalId.startsWith('seed:')) await directory().remove(user.externalId);
  await uploads().remove(photoPath(user.id)).catch(() => {});
  await tx((c) => deleteAccountData(c, user.id));
  return { deleted: true };
}
