import { randomInt } from 'node:crypto';
import type pg from 'pg';
import { config } from './config.js';
import { db, tx } from './db.js';
import { sendEmail } from './email.js';
import { conflict, HttpError, notFound } from './errors.js';
import { notify } from './notifications.js';
import type { CurrentUser } from './users.js';

// How students and instructors connect: invitations (IN1, IN2) and transfers (IN5).

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const newToken = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const DAYS = 14;

export const joinLink = (token: string) => `${config().appBaseUrl || ''}/join/${token}`;

const INVITATION = `
  select i.id, i.token, i.method, i.email, i.phone, i.note, i.created_at as "createdAt", i.expires_at as "expiresAt",
         i.sent_at as "sentAt", i.accepted_at as "acceptedAt", i.cancelled_at as "cancelledAt",
         case when a.id is null then null else json_build_object('id', a.id, 'displayName', a.display_name) end as "acceptedBy",
         case when i.accepted_at is not null then 'accepted' when i.cancelled_at is not null then 'cancelled'
              when i.expires_at <= now() then 'expired' else 'pending' end as status
    from invitations i left join users a on a.id = i.accepted_by`;

type Row = { token: string } & Record<string, unknown>;
const withLink = (r: Row) => ({ ...r, link: joinLink(r.token) });

async function sendInviteEmail(instructorName: string, email: string, token: string, note?: string | null): Promise<boolean> {
  return sendEmail({
    to: [email],
    subject: `${instructorName} invited you to BluGreen AI`,
    text: [
      `${instructorName} invited you to BluGreen AI, the golf coach that remembers your lessons and answers your questions in real time.`,
      note ? `\n"${note}"\n` : '',
      `Join here (the link works for ${DAYS} days): ${joinLink(token)}`,
    ].join('\n'),
  });
}

export async function createInvitation(
  instructor: CurrentUser,
  b: { method: 'qr' | 'link' | 'email' | 'sms' | 'contacts'; email?: string; phone?: string; note?: string },
) {
  if (b.method === 'email' && !b.email) throw new HttpError(400, 'invalid_request', 'An email invitation needs an email address');
  const pool = await db();
  const r = await pool.query<{ id: string; token: string }>(
    `insert into invitations (instructor_id, token, method, email, phone, note, expires_at)
     values ($1, $2, $3, $4, $5, $6, now() + make_interval(days => ${DAYS})) returning id, token`,
    [instructor.id, newToken(), b.method, b.email?.toLowerCase() ?? null, b.phone ?? null, b.note ?? null],
  );
  if (b.method === 'email' && b.email) {
    const sent = await sendInviteEmail(instructor.displayName || 'Your instructor', b.email, r.rows[0].token, b.note);
    if (sent) await pool.query('update invitations set sent_at = now() where id = $1', [r.rows[0].id]);
  }
  return withLink((await pool.query<Row>(`${INVITATION} where i.id = $1`, [r.rows[0].id])).rows[0]);
}

export async function listInvitations(instructorId: string) {
  const r = await (await db()).query<Row>(
    `${INVITATION} where i.instructor_id = $1 and i.created_at > now() - interval '60 days' order by i.created_at desc limit 100`,
    [instructorId],
  );
  return r.rows.map(withLink);
}

/** Resend: another 14 days, and the email again for an email invitation. */
export async function resendInvitation(instructor: CurrentUser, id: string) {
  const pool = await db();
  const r = await pool.query<{ token: string; method: string; email: string | null; note: string | null }>(
    `update invitations set expires_at = now() + make_interval(days => ${DAYS}), cancelled_at = null
      where id = $1 and instructor_id = $2 and accepted_at is null returning token, method, email, note`,
    [id, instructor.id],
  );
  if (!r.rowCount) throw notFound('No such open invitation');
  const i = r.rows[0];
  if (i.method === 'email' && i.email) {
    if (await sendInviteEmail(instructor.displayName || 'Your instructor', i.email, i.token, i.note)) {
      await pool.query('update invitations set sent_at = now() where id = $1', [id]);
    }
  }
  return withLink((await pool.query<Row>(`${INVITATION} where i.id = $1`, [id])).rows[0]);
}

export async function cancelInvitation(instructorId: string, id: string): Promise<void> {
  const r = await (await db()).query(
    'update invitations set cancelled_at = now() where id = $1 and instructor_id = $2 and accepted_at is null and cancelled_at is null',
    [id, instructorId],
  );
  if (!r.rowCount) throw notFound('No such open invitation');
}

const OPEN = `accepted_at is null and cancelled_at is null and expires_at > now()`;

/** Whether a token is an open invitation; lets a new person sign up without an invite code. */
export async function openInvitationId(c: pg.PoolClient, token: string | undefined): Promise<string | null> {
  const t = (token ?? '').trim().toUpperCase();
  if (!/^[2-9A-HJ-NP-Z]{10}$/.test(t)) return null;
  const r = await c.query<{ id: string }>(`select id from invitations where token = $1 and ${OPEN}`, [t]);
  return r.rows[0]?.id ?? null;
}

/** Before sign-in: who sent this invitation, for the join page. */
export async function invitationInfo(token: string) {
  const t = token.trim().toUpperCase();
  const r = await (await db()).query<{ instructor: string; photo: string | null; instructor_id: string; open: boolean }>(
    `select u.display_name as instructor, u.photo_updated_at as photo, u.id as instructor_id, (${OPEN}) as open
       from invitations i join users u on u.id = i.instructor_id where i.token = $1`,
    [t],
  );
  const row = r.rows[0];
  if (!row) throw notFound('This invitation does not exist');
  return { instructor: { id: row.instructor_id, displayName: row.instructor }, valid: row.open };
}

/** The person opening the invitation becomes this instructor's student (IN1). One confirmation. */
export async function acceptInvitation(user: CurrentUser, token: string) {
  const t = token.trim().toUpperCase();
  const result = await tx(async (c) => {
    const inv = (
      await c.query<{ id: string; instructor_id: string }>(`select id, instructor_id from invitations where token = $1 and ${OPEN} for update`, [t])
    ).rows[0];
    if (!inv) throw new HttpError(410, 'invitation_closed', 'This invitation was used, cancelled or has expired. Ask for a new one.');
    if (inv.instructor_id === user.id) throw new HttpError(400, 'invalid_request', 'This is your own invitation');
    await c.query(
      `insert into instructor_students (student_id, instructor_id, status, accepted_at) values ($1, $2, 'active', now())
       on conflict (student_id) do update
         set instructor_id = excluded.instructor_id, status = 'active', requested_at = now(), accepted_at = now(), shares_history = true`,
      [user.id, inv.instructor_id],
    );
    await c.query('update invitations set accepted_by = $2, accepted_at = now() where id = $1', [inv.id, user.id]);
    return inv.instructor_id;
  });
  await notify(result, {
    kind: 'invitation',
    title: `${user.displayName || 'Someone'} accepted your invitation`,
    body: 'They are now in your student directory.',
    link: '/instructor/students',
  });
  return { instructorId: result };
}

// --- IN5: transfers --------------------------------------------------------------------------

const TRANSFER = `
  select t.id, t.status, t.created_at as "createdAt", t.student_accepted_at as "studentAcceptedAt",
         t.instructor_accepted_at as "instructorAcceptedAt", t.share_history as "shareHistory",
         json_build_object('id', s.id, 'displayName', s.display_name) as student,
         case when f.id is null then null else json_build_object('id', f.id, 'displayName', f.display_name) end as "from",
         json_build_object('id', o.id, 'displayName', o.display_name) as "to"
    from student_transfers t
    join users s on s.id = t.student_id
    left join users f on f.id = t.from_instructor_id
    join users o on o.id = t.to_instructor_id`;

/** The current instructor proposes moving a student to another instructor. */
export async function startTransfer(fromInstructor: CurrentUser, studentId: string, toInstructorId: string) {
  if (toInstructorId === fromInstructor.id) throw new HttpError(400, 'invalid_request', 'Pick another instructor');
  const pool = await db();
  const linked = await pool.query(`select 1 from instructor_students where instructor_id = $1 and student_id = $2 and status = 'active'`, [
    fromInstructor.id,
    studentId,
  ]);
  if (!linked.rowCount) throw notFound('Not one of your current students');
  const isInstructor = await pool.query(`select 1 from user_roles where user_id = $1 and role = 'instructor'`, [toInstructorId]);
  if (!isInstructor.rowCount || toInstructorId === studentId) throw notFound('No such instructor');
  let id: string;
  try {
    id = (
      await pool.query<{ id: string }>(
        `insert into student_transfers (student_id, from_instructor_id, to_instructor_id) values ($1, $2, $3) returning id`,
        [studentId, fromInstructor.id, toInstructorId],
      )
    ).rows[0].id;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('A transfer for this student is already waiting');
    throw err;
  }
  const toName = (await pool.query<{ n: string }>('select display_name n from users where id = $1', [toInstructorId])).rows[0].n;
  const studentName = (await pool.query<{ n: string }>('select display_name n from users where id = $1', [studentId])).rows[0].n;
  await notify(studentId, {
    kind: 'student',
    title: `${fromInstructor.displayName} suggests ${toName} as your instructor`,
    body: 'Accept or decline, and choose whether they see your past lessons.',
    link: '/student/instructor',
  });
  await notify(toInstructorId, {
    kind: 'student',
    title: `${fromInstructor.displayName} wants to transfer ${studentName} to you`,
    link: '/instructor/students',
  });
  return (await pool.query(`${TRANSFER} where t.id = $1`, [id])).rows[0];
}

export async function pendingTransferForStudent(studentId: string) {
  return (await (await db()).query(`${TRANSFER} where t.student_id = $1 and t.status = 'pending'`, [studentId])).rows[0] ?? null;
}

export async function incomingTransfers(instructorId: string) {
  return (await (await db()).query(`${TRANSFER} where t.to_instructor_id = $1 and t.status = 'pending' order by t.created_at`, [instructorId])).rows;
}

/** Completes the transfer when the student and the receiving instructor have both accepted. */
async function settle(c: pg.PoolClient, id: string): Promise<'completed' | 'pending'> {
  const t = (
    await c.query<{ student_id: string; to_instructor_id: string; s: boolean; i: boolean; share: boolean | null }>(
      `select student_id, to_instructor_id, student_accepted_at is not null s, instructor_accepted_at is not null i, share_history share
         from student_transfers where id = $1`,
      [id],
    )
  ).rows[0];
  if (!t.s || !t.i) return 'pending';
  await c.query(
    `insert into instructor_students (student_id, instructor_id, status, accepted_at, shares_history) values ($1, $2, 'active', now(), $3)
     on conflict (student_id) do update
       set instructor_id = excluded.instructor_id, status = 'active', requested_at = now(), accepted_at = now(),
           shares_history = excluded.shares_history`,
    [t.student_id, t.to_instructor_id, !!t.share],
  );
  await c.query(`update student_transfers set status = 'completed', decided_at = now() where id = $1`, [id]);
  return 'completed';
}

async function finish(id: string, outcome: 'completed' | 'declined' | 'pending', by: string) {
  const pool = await db();
  const t = (await pool.query<{ student: { id: string; displayName: string }; from: { id: string } | null; to: { id: string; displayName: string } }>(
    `${TRANSFER} where t.id = $1`,
    [id],
  )).rows[0];
  if (outcome === 'pending') return;
  const everyone = [t.student.id, t.to.id, t.from?.id].filter((x): x is string => !!x && x !== by);
  await notify(everyone, {
    kind: 'student',
    title:
      outcome === 'completed'
        ? `${t.student.displayName} is now ${t.to.displayName}'s student`
        : `The transfer of ${t.student.displayName} to ${t.to.displayName} was declined`,
    link: '/',
  });
}

export async function respondAsStudent(studentId: string, id: string, accept: boolean, shareHistory: boolean) {
  const outcome = await tx(async (c) => {
    const r = await c.query(
      `update student_transfers set ${accept ? 'student_accepted_at = now(), share_history = $3' : `status = 'declined', decided_at = now()`}
        where id = $1 and student_id = $2 and status = 'pending'${accept ? '' : ' and $3::boolean is not null'}`,
      [id, studentId, shareHistory],
    );
    if (!r.rowCount) throw notFound('No such transfer waiting');
    return accept ? settle(c, id) : ('declined' as const);
  });
  await finish(id, outcome, studentId);
  return pendingTransferForStudent(studentId);
}

export async function respondAsInstructor(instructorId: string, id: string, accept: boolean) {
  const outcome = await tx(async (c) => {
    const r = await c.query(
      `update student_transfers set ${accept ? 'instructor_accepted_at = now()' : `status = 'declined', decided_at = now()`}
        where id = $1 and to_instructor_id = $2 and status = 'pending'`,
      [id, instructorId],
    );
    if (!r.rowCount) throw notFound('No such transfer waiting');
    return accept ? settle(c, id) : ('declined' as const);
  });
  await finish(id, outcome, instructorId);
  return incomingTransfers(instructorId);
}
