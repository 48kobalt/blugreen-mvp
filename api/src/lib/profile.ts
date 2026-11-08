import { z } from 'zod';
import { db } from './db.js';

// Profile and settings changes, shared by the screens and the coach (AI3).

// BluGreen is for adults: a birthday, when given, must be at least 18 years ago.
export function isAdult(day: string): boolean {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return false;
  const limit = new Date();
  limit.setUTCFullYear(limit.getUTCFullYear() - 18);
  return d <= limit && d.getUTCFullYear() >= 1900;
}

export const accountDetails = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  birthday: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a real date, year first (YYYY-MM-DD)')
    .refine(isAdult, 'Must be a real date at least 18 years ago')
    .nullable()
    .optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+()\-. ]{7,30}$/, 'Digits, spaces and + ( ) - . only')
    .nullable()
    .optional(),
});

export async function updateAccountDetails(userId: string, b: z.infer<typeof accountDetails>) {
  const r = await (await db()).query(
    `update users
        set display_name = coalesce($2, display_name),
            birthday = case when $5 then $3::date else birthday end,
            phone = case when $6 then $4 else phone end
      where id = $1
      returning display_name as "displayName", to_char(birthday, 'YYYY-MM-DD') as birthday, phone`,
    [userId, b.displayName ?? null, b.birthday ?? null, b.phone ?? null, b.birthday !== undefined, b.phone !== undefined],
  );
  return r.rows[0];
}

export const STUDENT_PROFILE = `
  select handicap::float as handicap, dominant_hand as "dominantHand", home_course as "homeCourse", goals, bio,
         updated_at as "updatedAt"
    from student_profiles where user_id = $1`;

export const studentProfileFields = z.object({
  handicap: z.number().min(-10).max(54).nullable().optional(),
  dominantHand: z.enum(['right', 'left']).nullable().optional(),
  homeCourse: z.string().trim().max(200).nullable().optional(),
  goals: z.string().trim().max(2000).nullable().optional(),
  bio: z.string().trim().max(4000).nullable().optional(),
});
export type StudentProfileFields = z.infer<typeof studentProfileFields>;

const COLUMNS: Record<keyof StudentProfileFields, string> = {
  handicap: 'handicap',
  dominantHand: 'dominant_hand',
  homeCourse: 'home_course',
  goals: 'goals',
  bio: 'bio',
};

/** Changes only the fields given; the profile screen sends them all. */
export async function patchStudentProfile(userId: string, p: StudentProfileFields) {
  const pool = await db();
  await pool.query('insert into student_profiles (user_id) values ($1) on conflict do nothing', [userId]);
  const keys = (Object.keys(COLUMNS) as (keyof StudentProfileFields)[]).filter((k) => p[k] !== undefined);
  if (keys.length) {
    const sets = keys.map((k, i) => `${COLUMNS[k]} = $${i + 2}`).join(', ');
    await pool.query(`update student_profiles set ${sets}, updated_at = now() where user_id = $1`, [
      userId,
      ...keys.map((k) => p[k] ?? null),
    ]);
  }
  return (await pool.query(STUDENT_PROFILE, [userId])).rows[0];
}

// Site settings (S1).

export const settingsFields = z.object({
  theme: z.enum(['system', 'light', 'dark']).optional(),
  timeZone: z
    .string()
    .max(64)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, 'Not a time zone')
    .nullable()
    .optional(),
  notifyMessages: z.boolean().optional(),
  notifyLessons: z.boolean().optional(),
  notifyPlatform: z.boolean().optional(),
});
export type SettingsFields = z.infer<typeof settingsFields>;

const SETTINGS = `
  select theme, time_zone as "timeZone", notify_messages as "notifyMessages", notify_lessons as "notifyLessons",
         notify_platform as "notifyPlatform"
    from user_settings where user_id = $1`;

const DEFAULTS = { theme: 'system', timeZone: null, notifyMessages: true, notifyLessons: true, notifyPlatform: true };

export async function getSettings(userId: string) {
  return (await (await db()).query(SETTINGS, [userId])).rows[0] ?? DEFAULTS;
}

const SETTING_COLUMNS: Record<keyof SettingsFields, string> = {
  theme: 'theme',
  timeZone: 'time_zone',
  notifyMessages: 'notify_messages',
  notifyLessons: 'notify_lessons',
  notifyPlatform: 'notify_platform',
};

export async function updateSettings(userId: string, s: SettingsFields) {
  const pool = await db();
  await pool.query('insert into user_settings (user_id) values ($1) on conflict do nothing', [userId]);
  const keys = (Object.keys(SETTING_COLUMNS) as (keyof SettingsFields)[]).filter((k) => s[k] !== undefined);
  if (keys.length) {
    const sets = keys.map((k, i) => `${SETTING_COLUMNS[k]} = $${i + 2}`).join(', ');
    await pool.query(`update user_settings set ${sets}, updated_at = now() where user_id = $1`, [
      userId,
      ...keys.map((k) => s[k] ?? null),
    ]);
  }
  return getSettings(userId);
}
