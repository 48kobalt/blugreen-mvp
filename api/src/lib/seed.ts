import type pg from 'pg';
import { config } from './config.js';
import { tx } from './db.js';
import { HttpError } from './errors.js';
import { issueKey } from './instructor-key.js';

// Dev sample data: 2 instructors, 4 students, lesson catalogues, lessons and golf notes.
// Every seed account has is_seed = true and everything else hangs off those accounts, so a
// reset deletes exactly the sample data (and anything attached to a sample account) and
// leaves real accounts alone.

const INSTRUCTORS = [
  {
    key: 'alex',
    name: 'Alex Rivera',
    bio: 'PGA teaching professional focused on short game and course management.',
    location: 'Austin, TX',
    specialties: ['short game', 'putting', 'course management'],
    certifications: 'PGA Class A',
    lessons: [
      { title: 'Short game tune-up', minutes: 45, cents: 7500, description: 'Chipping, pitching and bunker play.' },
      { title: 'Putting lab', minutes: 30, cents: 5000, description: 'Green reading and stroke mechanics.' },
      { title: 'Playing lesson (9 holes)', minutes: 120, cents: 18000, description: 'Strategy on the course.' },
    ],
  },
  {
    key: 'morgan',
    name: 'Morgan Lee',
    bio: 'Full-swing coach who uses video and launch monitor data.',
    location: 'Scottsdale, AZ',
    specialties: ['full swing', 'driver', 'video analysis'],
    certifications: 'TPI Level 2',
    lessons: [
      { title: 'Full swing assessment', minutes: 60, cents: 9500, description: 'Video and launch monitor baseline.' },
      { title: 'Driver distance session', minutes: 45, cents: 8000, description: 'Speed, launch and spin.' },
    ],
  },
] as const;

const STUDENTS = [
  { key: 'jamie', name: 'Jamie Chen', handicap: 18.4, hand: 'right', course: 'Lions Municipal', goals: 'Break 90', coach: 'alex', status: 'active' },
  { key: 'taylor', name: 'Taylor Brooks', handicap: 9.2, hand: 'left', course: 'Barton Creek', goals: 'Get up and down more often', coach: 'alex', status: 'active' },
  { key: 'casey', name: 'Casey Patel', handicap: 24.0, hand: 'right', course: 'Papago', goals: 'Stop slicing the driver', coach: 'morgan', status: 'active' },
  { key: 'riley', name: 'Riley Gomez', handicap: 32.5, hand: 'right', course: 'Grayhawk', goals: 'Learn the basics', coach: 'morgan', status: 'pending' },
] as const;

export function seedEmail(key: string): string {
  return config().seedEmailTemplate.replace('{name}', key).toLowerCase();
}

export interface SeedResult {
  created: boolean;
  removedAccounts: number;
  accounts: { name: string; email: string; role: 'instructor' | 'student'; instructorKey?: string }[];
}

async function addUser(c: pg.PoolClient, key: string, name: string): Promise<string> {
  const r = await c.query<{ id: string }>(
    `insert into users (external_id, email, display_name, is_seed) values ($1, $2, $3, true) returning id`,
    [`seed:${key}`, seedEmail(key), name],
  );
  const id = r.rows[0].id;
  await c.query(`insert into user_roles (user_id, role) values ($1, 'student')`, [id]);
  return id;
}

const daysFromNow = (d: number, hour = 15) => {
  const t = new Date();
  t.setUTCDate(t.getUTCDate() + d);
  t.setUTCHours(hour, 0, 0, 0);
  return t.toISOString();
};

/**
 * Loads the sample data if it is not there yet. With reset, first deletes the sample accounts
 * and everything attached to them. Returns the instructor keys it issued (Dev only).
 */
export async function seed(opts: { reset?: boolean; actorId?: string | null } = {}): Promise<SeedResult> {
  if (!config().allowsSeed) throw new HttpError(403, 'seed_not_allowed', 'Sample data is only for Dev');

  return tx(async (c) => {
    // One seed at a time.
    await c.query('select pg_advisory_xact_lock(4815162343)');
    let removed = 0;
    if (opts.reset) removed = (await c.query('delete from users where is_seed')).rowCount ?? 0;

    const existing = await c.query('select 1 from users where is_seed limit 1');
    if (existing.rowCount) return { created: false, removedAccounts: removed, accounts: [] };

    const accounts: SeedResult['accounts'] = [];
    const ids: Record<string, string> = {};
    const lessonTypes: Record<string, string[]> = {};

    for (const i of INSTRUCTORS) {
      const id = await addUser(c, i.key, i.name);
      ids[i.key] = id;
      await c.query(`insert into student_profiles (user_id) values ($1)`, [id]);
      const key = await issueKey(id, opts.actorId ?? null, c);
      await c.query(
        `update instructor_profiles set bio = $2, location = $3, specialties = $4, certifications = $5 where user_id = $1`,
        [id, i.bio, i.location, i.specialties, i.certifications],
      );
      lessonTypes[i.key] = [];
      for (const l of i.lessons) {
        const t = await c.query<{ id: string }>(
          `insert into lesson_types (instructor_id, title, description, duration_minutes, price_cents)
           values ($1, $2, $3, $4, $5) returning id`,
          [id, l.title, l.description, l.minutes, l.cents],
        );
        lessonTypes[i.key].push(t.rows[0].id);
      }
      accounts.push({ name: i.name, email: seedEmail(i.key), role: 'instructor', instructorKey: key });
    }

    for (const s of STUDENTS) {
      const id = await addUser(c, s.key, s.name);
      ids[s.key] = id;
      await c.query(
        `insert into student_profiles (user_id, handicap, dominant_hand, home_course, goals) values ($1, $2, $3, $4, $5)`,
        [id, s.handicap, s.hand, s.course, s.goals],
      );
      await c.query(
        `insert into instructor_students (student_id, instructor_id, status, accepted_at)
         values ($1, $2, $3, case when $3 = 'active' then now() end)`,
        [id, ids[s.coach], s.status],
      );
      accounts.push({ name: s.name, email: seedEmail(s.key), role: 'student' });
    }

    const lesson = async (
      student: string,
      coach: string,
      typeIndex: number,
      status: string,
      start: string | null,
      extra: { note?: string; times?: string; location?: string } = {},
    ) => {
      const r = await c.query<{ id: string }>(
        `insert into lessons (student_id, instructor_id, lesson_type_id, status, scheduled_start, location,
                              request_note, preferred_times)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [ids[student], ids[coach], lessonTypes[coach][typeIndex], status, start, extra.location ?? null,
         extra.note ?? null, extra.times ?? null],
      );
      return r.rows[0].id;
    };
    const note = (student: string, author: string, lessonId: string | null, source: string, body: string) =>
      c.query(
        `insert into golf_notes (student_id, lesson_id, author_id, source, body) values ($1, $2, $3, $4, $5)`,
        [ids[student], lessonId, ids[author], source, body],
      );

    const jamie1 = await lesson('jamie', 'alex', 0, 'completed', daysFromNow(-14), { location: 'Practice green' });
    await note('jamie', 'alex', jamie1, 'speech',
      'Ball position was too far back on chips. Move it to the middle, keep hands ahead, and let the club bounce. Practice the 3-ball ladder drill twice a week.');
    await note('jamie', 'jamie', jamie1, 'speech',
      'Felt much better with the ball in the middle. Still decelerating on longer chips.');
    await lesson('jamie', 'alex', 1, 'scheduled', daysFromNow(5), { location: 'Putting green' });

    const taylor1 = await lesson('taylor', 'alex', 2, 'completed', daysFromNow(-7, 17));
    await note('taylor', 'alex', taylor1, 'speech',
      'Great decisions off the tee. Lay up to full-wedge yardage on the par 5s instead of going for it from 230.');
    await lesson('taylor', 'alex', 0, 'requested', null, { note: 'Bunker shots keep coming out thin', times: 'Weekday mornings' });

    const casey1 = await lesson('casey', 'morgan', 0, 'completed', daysFromNow(-10));
    await note('casey', 'morgan', casey1, 'speech',
      'Out-to-in path about 6 degrees with an open face. Work on the split-hand drill and a stronger grip. Baseline driver carry 185 yards.');
    await note('casey', 'casey', null, 'typed', 'Range session: stronger grip helped, fewer slices but some hooks now.');
    await lesson('casey', 'morgan', 1, 'scheduled', daysFromNow(3, 18), { location: 'Bay 4' });

    return { created: true, removedAccounts: removed, accounts };
  });
}
