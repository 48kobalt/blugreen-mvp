import type pg from 'pg';
import { config } from './config.js';
import { tx } from './db.js';
import { HttpError } from './errors.js';
import { issueKey } from './instructor-key.js';

// Dev sample data (the plan is the project's mvp/dev-sample-data.md): instructor Michael
// Kathie, his students Sarah Farrad and Jon Augusta, a lesson catalogue, past and upcoming
// lessons, golf notes and messages. The super user (the first ADMIN_EXTERNAL_IDS account, Ken)
// is a real account: the seed makes it an instructor and Michael's student and attaches
// sample rows to it, but never deletes it.
//
// Every sample account has users.is_seed, and every sample row attached to a real account
// has its own is_seed, so a reset deletes exactly the sample data and leaves accounts and
// data created after deployment alone.

const SUPER_USER = {
  name: 'Ken Osterhaus',
  birthday: '1980-01-01',
  phone: '555-555-0100',
  bio: 'Founder of BluGreen. Former baseball player, weekend golfer working on a consistent ball flight.',
  instructorBio: 'BluGreen founder. Test instructor account for the BluGreen MVP.',
  handicap: 21.0,
  course: 'Lacoma Golf Course',
  goals: 'Stop pushing the ball right',
};

const MICHAEL = {
  key: 'michael',
  name: 'Michael Kathie',
  birthday: '1976-04-12',
  phone: '555-555-0101',
  bio: 'PGA teaching professional, 20 years coaching adult beginners and returning golfers. Likes simple feels over swing theory.',
  location: 'Lacoma Golf Course',
  specialties: ['irons', 'chipping', 'putting', 'short game', 'beginners'],
  city: 'East Dubuque',
  region: 'IL',
  certifications: 'PGA Class A',
};

// Michael's lesson catalogue, in the order the lessons below refer to them.
const CATALOGUE = [
  { title: 'Full swing fundamentals', minutes: 60, cents: 9000, description: 'Grip, alignment and a repeatable swing.' },
  { title: 'Short game tune-up', minutes: 45, cents: 7000, description: 'Chipping, pitching and bunker play.' },
  { title: 'Putting lab', minutes: 30, cents: 5000, description: 'Green reading, speed and stroke.' },
  { title: 'Playing lesson (9 holes)', minutes: 120, cents: 18000, description: 'Strategy and decisions on the course.' },
] as const;
const [FULL_SWING, SHORT_GAME, PUTTING, PLAYING] = [0, 1, 2, 3];

const STUDENTS = [
  {
    key: 'sarah',
    name: 'Sarah Farrad',
    birthday: '1991-08-23',
    phone: '555-555-0102',
    bio: 'Picked up golf three years ago. Plays nine holes after work and wants to break 100.',
    handicap: 28.4,
    course: 'Lacoma Golf Course',
    goals: 'Break 100',
  },
  {
    key: 'jon',
    name: 'Jon Augusta',
    birthday: '1985-11-03',
    phone: '555-555-0103',
    bio: 'Former college baseball catcher. Long off the tee, inconsistent around the greens.',
    handicap: 16.2,
    course: 'Lacoma Golf Course',
    goals: 'Get up and down from 30 yards',
  },
] as const;

export function seedEmail(key: string): string {
  return config().seedEmailTemplate.replace('{name}', key).toLowerCase();
}

/** The sample people who get Dev test logins. */
export const SAMPLE_PEOPLE: { key: string; name: string; role: 'instructor' | 'student' }[] = [
  { key: MICHAEL.key, name: MICHAEL.name, role: 'instructor' },
  ...STUDENTS.map((s) => ({ key: s.key, name: s.name, role: 'student' as const })),
];

export interface SeedResult {
  created: boolean;
  removedAccounts: number;
  accounts: { name: string; email: string; role: 'instructor' | 'student'; instructorKey?: string }[];
  /** The super user's part: null when no admin account is configured. */
  superUser: { name: string; externalId: string; instructorKey?: string } | null;
}

const at = (days: number, hour = 15) => {
  const t = new Date();
  t.setUTCDate(t.getUTCDate() + days);
  t.setUTCHours(hour, 0, 0, 0);
  return t.toISOString();
};

async function addSeedUser(
  c: pg.PoolClient,
  p: { key: string; name: string; birthday: string; phone: string },
  logins: Record<string, string>,
): Promise<string> {
  // Attach the account straight to the person's Dev test login, if it has one and no other
  // account uses it; otherwise a test login with the sample email claims it on first sign-in.
  const login = logins[p.key];
  const free = login ? !(await c.query('select 1 from users where external_id = $1', [login])).rowCount : false;
  const r = await c.query<{ id: string }>(
    `insert into users (external_id, email, display_name, birthday, phone, is_seed)
     values ($1, $2, $3, $4, $5, true) returning id`,
    [free ? login : `seed:${p.key}`, seedEmail(p.key), p.name, p.birthday, p.phone],
  );
  await c.query(`insert into user_roles (user_id, role) values ($1, 'student')`, [r.rows[0].id]);
  return r.rows[0].id;
}

/** Finds or creates the super user's account and gives it every role. Fills only empty fields. */
async function prepareSuperUser(c: pg.PoolClient, externalId: string, actorId: string | null) {
  const r = await c.query<{ id: string }>(
    `insert into users (external_id, display_name, birthday, phone) values ($1, $2, $3, $4)
     on conflict (external_id) do update
       set display_name = case when users.display_name = '' then excluded.display_name else users.display_name end,
           birthday = coalesce(users.birthday, excluded.birthday),
           phone = coalesce(users.phone, excluded.phone)
     returning id`,
    [externalId, SUPER_USER.name, SUPER_USER.birthday, SUPER_USER.phone],
  );
  const id = r.rows[0].id;
  await c.query(
    `insert into user_roles (user_id, role) values ($1, 'student'), ($1, 'admin') on conflict do nothing`,
    [id],
  );
  await c.query(
    `insert into student_profiles (user_id, handicap, dominant_hand, home_course, goals, bio)
     values ($1, $2, 'right', $3, $4, $5)
     on conflict (user_id) do update
       set handicap = coalesce(student_profiles.handicap, excluded.handicap),
           dominant_hand = coalesce(student_profiles.dominant_hand, excluded.dominant_hand),
           home_course = coalesce(student_profiles.home_course, excluded.home_course),
           goals = coalesce(student_profiles.goals, excluded.goals),
           bio = coalesce(student_profiles.bio, excluded.bio)`,
    [id, SUPER_USER.handicap, SUPER_USER.course, SUPER_USER.goals, SUPER_USER.bio],
  );
  // An instructor key only if there is none yet, so a reload never invalidates the one in use.
  const hasKey = await c.query('select 1 from instructor_keys where user_id = $1 and revoked_at is null', [id]);
  const instructorKey = hasKey.rowCount ? undefined : await issueKey(id, actorId ?? id, c);
  await c.query(
    `update instructor_profiles set bio = coalesce(bio, $2), location = coalesce(location, $3) where user_id = $1`,
    [id, SUPER_USER.instructorBio, MICHAEL.location],
  );
  return { id, instructorKey };
}

/**
 * Loads the sample data if it is not there yet. With reset, first deletes all sample rows and
 * accounts. Returns the instructor keys it issued (Dev only).
 */
export async function seed(
  opts: { reset?: boolean; actorId?: string | null; logins?: Record<string, string> } = {},
): Promise<SeedResult> {
  const logins = opts.logins ?? {};
  if (!config().allowsSeed) throw new HttpError(403, 'seed_not_allowed', 'Sample data is only for Dev');

  return tx(async (c) => {
    // One seed at a time.
    await c.query('select pg_advisory_xact_lock(4815162343)');
    let removed = 0;
    if (opts.reset) {
      for (const table of ['messages', 'golf_notes', 'lessons', 'lesson_types', 'instructor_students']) {
        await c.query(`delete from ${table} where is_seed`);
      }
      removed = (await c.query('delete from users where is_seed')).rowCount ?? 0;
    }

    const existing = await c.query('select 1 from users where is_seed limit 1');
    if (existing.rowCount) return { created: false, removedAccounts: removed, accounts: [], superUser: null };

    const accounts: SeedResult['accounts'] = [];
    const ids: Record<string, string> = {};

    // Michael and his catalogue.
    const michael = await addSeedUser(c, MICHAEL, logins);
    ids.michael = michael;
    await c.query(`insert into student_profiles (user_id) values ($1)`, [michael]);
    const michaelKey = await issueKey(michael, opts.actorId ?? null, c);
    await c.query(
      `update instructor_profiles set bio = $2, location = $3, specialties = $4, certifications = $5, city = $6, region = $7,
              listed = true, time_zone = 'America/Chicago' where user_id = $1`,
      [michael, MICHAEL.bio, MICHAEL.location, MICHAEL.specialties, MICHAEL.certifications, MICHAEL.city, MICHAEL.region],
    );
    // Teaches Tuesday to Saturday, 8 am to 5 pm Central, so students can book open times (ST4).
    for (const weekday of [2, 3, 4, 5, 6]) {
      await c.query(
        'insert into instructor_availability (instructor_id, weekday, start_minute, end_minute) values ($1, $2, 480, 1020)',
        [michael, weekday],
      );
    }
    const lessonTypes: string[] = [];
    for (const l of CATALOGUE) {
      const t = await c.query<{ id: string }>(
        `insert into lesson_types (instructor_id, title, description, duration_minutes, price_cents, is_seed)
         values ($1, $2, $3, $4, $5, true) returning id`,
        [michael, l.title, l.description, l.minutes, l.cents],
      );
      lessonTypes.push(t.rows[0].id);
    }
    accounts.push({ name: MICHAEL.name, email: seedEmail(MICHAEL.key), role: 'instructor', instructorKey: michaelKey });

    // Michael's students.
    const link = (student: string) =>
      c.query(
        `insert into instructor_students (student_id, instructor_id, status, accepted_at, is_seed)
         values ($1, $2, 'active', now(), true) on conflict (student_id) do nothing`,
        [student, michael],
      );
    for (const s of STUDENTS) {
      const id = await addSeedUser(c, s, logins);
      ids[s.key] = id;
      await c.query(
        `insert into student_profiles (user_id, handicap, dominant_hand, home_course, goals, bio)
         values ($1, $2, 'right', $3, $4, $5)`,
        [id, s.handicap, s.course, s.goals, s.bio],
      );
      await link(id);
      accounts.push({ name: s.name, email: seedEmail(s.key), role: 'student' });
    }

    // The super user: an instructor with a one-lesson catalogue, and Michael's student.
    let superUser: SeedResult['superUser'] = null;
    const superExternalId = config().adminExternalIds[0];
    if (superExternalId) {
      const su = await prepareSuperUser(c, superExternalId, opts.actorId ?? null);
      ids.ken = su.id;
      await c.query(
        `insert into lesson_types (instructor_id, title, description, duration_minutes, price_cents, is_seed)
         values ($1, 'Swing check', 'A quick look at one part of your swing.', 30, 4000, true)`,
        [su.id],
      );
      await link(su.id);
      superUser = { name: SUPER_USER.name, externalId: superExternalId, instructorKey: su.instructorKey };
    }

    const lesson = async (
      student: string,
      typeIndex: number,
      status: string,
      start: string | null,
      extra: { note?: string; times?: string; location?: string } = {},
    ) => {
      const r = await c.query<{ id: string }>(
        `insert into lessons (student_id, instructor_id, lesson_type_id, status, scheduled_start, location,
                              request_note, preferred_times, created_at, is_seed)
         values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($5::timestamptz - interval '7 days', now()), true)
         returning id`,
        [ids[student], michael, lessonTypes[typeIndex], status, start, extra.location ?? null,
         extra.note ?? null, extra.times ?? null],
      );
      return r.rows[0].id;
    };
    const note = (student: string, author: string, lessonId: string | null, when: string, source: string, body: string) =>
      c.query(
        `insert into golf_notes (student_id, lesson_id, author_id, source, body, created_at, updated_at, is_seed)
         values ($1, $2, $3, $4, $5, $6, $6, true)`,
        [ids[student], lessonId, ids[author], source, body, when],
      );

    // Sarah
    const sarahSwing = await lesson('sarah', FULL_SWING, 'completed', at(-21), { location: 'Lacoma range' });
    await note('sarah', 'michael', sarahSwing, at(-21, 17), 'speech',
      'Ball starting right and staying right. Feet and shoulders aimed right of the target. Lay an alignment stick at your toes on every range session and check it before each ball. Grip was weak: turn the left hand until you see two knuckles. Practice: 20 balls with the stick, 7 iron, half swings first.');
    const sarahShort = await lesson('sarah', SHORT_GAME, 'completed', at(-7), { location: 'Lacoma short game area' });
    await note('sarah', 'michael', sarahShort, at(-7, 17), 'speech',
      'Chips coming out thin because weight drifts back. Keep 60 percent on the lead foot and hands ahead of the ball. Use the "brush the grass" drill: 10 practice brushes, then 10 balls. Pick the landing spot first, then the club.');
    await note('sarah', 'sarah', null, at(-2, 20), 'typed',
      'Nine holes at Lacoma, shot 52. Alignment stick feel helped off the tee. Still chunked two chips when I rushed.');
    await lesson('sarah', PUTTING, 'cancelled', at(-4), { location: 'Lacoma putting green' });
    await lesson('sarah', PUTTING, 'scheduled', at(5), { location: 'Lacoma putting green' });
    await lesson('sarah', PLAYING, 'requested', null, {
      note: 'Would love to play a few holes together and work on decisions.',
      times: 'Saturday mornings',
    });

    // Jon
    const jonShort = await lesson('jon', SHORT_GAME, 'completed', at(-14), { location: 'Lacoma short game area' });
    await note('jon', 'michael', jonShort, at(-14, 17), 'speech',
      "Big swing speed, but chips are all wrists. Think of it like a catcher's short toss: quiet hands, body turns through. Narrow stance, ball in the middle, same rhythm for every length. Change the length of the backswing, not the speed.");
    const jonPutt = await lesson('jon', PUTTING, 'completed', at(-3), { location: 'Lacoma putting green' });
    await note('jon', 'michael', jonPutt, at(-3, 17), 'speech',
      'Putts breaking low because he decelerates. Make the through-stroke as long as the backstroke. Gate drill with two tees from 3 feet, 25 in a row. Read the putt from below the hole.');
    await note('jon', 'jon', null, at(-1, 19), 'typed',
      'Range session. Short toss feel worked on 20-yard chips, not yet on 40 yards.');
    await lesson('jon', PLAYING, 'scheduled', at(2, 14), { location: 'Lacoma, hole 1' });

    // Ken, as Michael's student
    if (ids.ken) {
      const kenSwing = await lesson('ken', FULL_SWING, 'completed', at(-10), { location: 'Lacoma range' });
      await note('ken', 'michael', kenSwing, at(-10, 17), 'speech',
        'Pushing the ball right. Use the baseball feel: square up to the ball and imagine hitting the ball down the third base line, so the swing goes left of where you aim and the ball starts straight. Keep the back elbow close on the way down.');
      await lesson('ken', SHORT_GAME, 'scheduled', at(9), { location: 'Lacoma short game area' });
    }

    // Messages
    const message = (
      m: { from?: string; to: string; siteAdmin?: boolean; body: string; when: string; read?: string },
    ) =>
      c.query(
        `insert into messages (sender_id, recipient_id, from_site_admin, body, created_at, read_at, is_seed)
         values ($1, $2, $3, $4, $5, $6, true)`,
        [m.from ? ids[m.from] : null, ids[m.to], m.siteAdmin ?? false, m.body, m.when, m.read ?? null],
      );
    for (const to of ['michael', 'sarah', 'jon']) {
      await message({
        from: ids.ken ? 'ken' : undefined,
        to,
        siteAdmin: true,
        body: 'Welcome to BluGreen Dev. This is sample data for testing; reply here if anything looks wrong.',
        when: at(-1, 13),
      });
    }
    await message({ from: 'sarah', to: 'michael', body: "Can we move Saturday's lesson to the afternoon?", when: at(-1, 16), read: at(-1, 17) });
    await message({ from: 'michael', to: 'sarah', body: "Yes, 2 pm works. I'll update the calendar.", when: at(-1, 17), read: at(-1, 18) });
    await message({ from: 'jon', to: 'michael', body: 'Should I keep using the gate drill every day?', when: new Date(Date.now() - 2 * 3600_000).toISOString() });

    return { created: true, removedAccounts: removed, accounts, superUser };
  });
}
