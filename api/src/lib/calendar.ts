import { createHash, randomBytes } from 'node:crypto';
import { config } from './config.js';
import { db } from './db.js';
import { notFound } from './errors.js';

// C2: one-way calendar sync. Each person gets a private link to an iCalendar feed of their
// lessons; Apple Calendar and Google Calendar subscribe to it. A lesson keeps one UID, so a change
// or cancellation updates the same event and nothing is duplicated. Events made in those
// calendars never come back to BluGreen.

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export const feedUrl = (token: string) => `${config().appBaseUrl || ''}/api/calendar/${token}.ics`;

/** A new private link; the old one stops working. Shown once. */
export async function newCalendarLink(userId: string) {
  const token = randomBytes(24).toString('base64url');
  await (await db()).query('update users set calendar_token_hash = $2 where id = $1', [userId, sha(token)]);
  return { url: feedUrl(token) };
}

export async function revokeCalendarLink(userId: string): Promise<void> {
  await (await db()).query('update users set calendar_token_hash = null where id = $1', [userId]);
}

export async function hasCalendarLink(userId: string): Promise<boolean> {
  const r = await (await db()).query('select 1 from users where id = $1 and calendar_token_hash is not null', [userId]);
  return !!r.rowCount;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Folds lines longer than 75 octets, as iCalendar requires. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 75) {
    let cut = 75;
    while (Buffer.byteLength(rest.slice(0, cut)) > 75) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

/** The feed for a link, or 404. Lessons as the student and as the instructor. */
export async function calendarFeed(token: string): Promise<string> {
  const pool = await db();
  const t = token.replace(/\.ics$/, '');
  const user = (await pool.query<{ id: string }>('select id from users where calendar_token_hash = $1', [sha(t)])).rows[0];
  if (!user) throw notFound();
  const lessons = await pool.query<{
    id: string;
    status: string;
    start: Date;
    minutes: number | null;
    title: string | null;
    location: string | null;
    student: string;
    instructor: string | null;
    student_id: string;
    updated_at: Date;
  }>(
    `select l.id, l.status, l.scheduled_start as start, t.duration_minutes as minutes,
            coalesce(t.title, l.former_lesson_title) as title, l.location,
            s.display_name as student, coalesce(i.display_name, l.former_instructor) as instructor, l.student_id, l.updated_at
       from lessons l
       join users s on s.id = l.student_id
       left join users i on i.id = l.instructor_id
       left join lesson_types t on t.id = l.lesson_type_id
      where (l.student_id = $1 or l.instructor_id = $1) and l.scheduled_start is not null
        and l.status in ('scheduled', 'completed', 'cancelled')
        and l.scheduled_start > now() - interval '180 days'`,
    [user.id],
  );
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BluGreen AI//Lessons//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:BluGreen lessons',
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    'X-PUBLISHED-TTL:PT15M',
  ];
  for (const l of lessons.rows) {
    const asStudent = l.student_id === user.id;
    const other = asStudent ? l.instructor ?? 'your instructor' : l.student;
    const end = new Date(l.start.getTime() + (l.minutes ?? 60) * 60_000);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${l.id}@blugreen.ai`,
      `DTSTAMP:${stamp(l.updated_at)}`,
      `LAST-MODIFIED:${stamp(l.updated_at)}`,
      `SEQUENCE:${Math.floor(l.updated_at.getTime() / 1000)}`,
      `DTSTART:${stamp(l.start)}`,
      `DTEND:${stamp(end)}`,
      fold(`SUMMARY:${esc(`${l.title ?? 'Golf lesson'} with ${other}`)}`),
      ...(l.location ? [fold(`LOCATION:${esc(l.location)}`)] : []),
      fold(`DESCRIPTION:${esc(`BluGreen AI lesson${l.status === 'completed' ? ' (completed)' : ''}. ${config().appBaseUrl || ''}`)}`),
      `STATUS:${l.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
