import { z } from 'zod';
import { db, tx } from './db.js';
import { HttpError, notFound } from './errors.js';

// ST4: when an instructor teaches. Students see only open times (never the instructor's lessons or
// time off), in steps of 30 minutes, at least 12 hours ahead and up to 60 days out.

const STEP = 30;
const LEAD_HOURS = 12;
const MAX_DAYS = 60;

export const weeklyInput = z.object({
  timeZone: z.string().max(64).refine(validZone, 'Not a time zone'),
  weekly: z
    .array(
      z.object({
        weekday: z.number().int().min(0).max(6),
        start: z.string().regex(/^\d\d:\d\d$/),
        end: z.string().regex(/^\d\d:\d\d$/),
      }),
    )
    .max(50),
});

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export async function getAvailability(instructorId: string) {
  const pool = await db();
  const tz = (await pool.query<{ time_zone: string | null }>('select time_zone from instructor_profiles where user_id = $1', [instructorId])).rows[0]?.time_zone;
  const weekly = await pool.query<{ weekday: number; start_minute: number; end_minute: number }>(
    'select weekday, start_minute, end_minute from instructor_availability where instructor_id = $1 order by weekday, start_minute',
    [instructorId],
  );
  const off = await pool.query(
    `select id, starts_at as "startsAt", ends_at as "endsAt", note from instructor_time_off
      where instructor_id = $1 and ends_at > now() order by starts_at`,
    [instructorId],
  );
  return {
    timeZone: tz ?? null,
    weekly: weekly.rows.map((w) => ({ weekday: w.weekday, start: toHhmm(w.start_minute), end: toHhmm(w.end_minute) })),
    timeOff: off.rows,
  };
}

export async function setAvailability(instructorId: string, a: z.infer<typeof weeklyInput>) {
  for (const w of a.weekly) {
    if (toMinutes(w.end) <= toMinutes(w.start)) throw new HttpError(400, 'invalid_request', 'Each block must end after it starts');
  }
  await tx(async (c) => {
    await c.query('insert into instructor_profiles (user_id) values ($1) on conflict do nothing', [instructorId]);
    await c.query('update instructor_profiles set time_zone = $2, updated_at = now() where user_id = $1', [instructorId, a.timeZone]);
    await c.query('delete from instructor_availability where instructor_id = $1', [instructorId]);
    for (const w of a.weekly) {
      await c.query(
        'insert into instructor_availability (instructor_id, weekday, start_minute, end_minute) values ($1, $2, $3, $4)',
        [instructorId, w.weekday, toMinutes(w.start), Math.min(toMinutes(w.end) || 1440, 1440)],
      );
    }
  });
  return getAvailability(instructorId);
}

export async function addTimeOff(instructorId: string, t: { startsAt: string; endsAt: string; note?: string }) {
  if (new Date(t.endsAt) <= new Date(t.startsAt)) throw new HttpError(400, 'invalid_request', 'Time off must end after it starts');
  await (await db()).query('insert into instructor_time_off (instructor_id, starts_at, ends_at, note) values ($1, $2, $3, $4)', [
    instructorId,
    t.startsAt,
    t.endsAt,
    t.note ?? null,
  ]);
  return getAvailability(instructorId);
}

export async function removeTimeOff(instructorId: string, id: string) {
  const r = await (await db()).query('delete from instructor_time_off where id = $1 and instructor_id = $2', [id, instructorId]);
  if (!r.rowCount) throw notFound();
  return getAvailability(instructorId);
}

/** The wall-clock parts of an instant in a time zone. */
function wall(d: Date, tz: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    weekday: 'short',
  }).formatToParts(d);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')!.value);
  return { year: n('year'), month: n('month'), day: n('day'), hour: n('hour') % 24, minute: n('minute'), weekday: wd };
}

/** The instant a wall-clock time in a time zone falls on. */
export function zonedToUtc(y: number, mo: number, d: number, minutes: number, tz: string): Date {
  const target = Date.UTC(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60);
  let t = target;
  for (let i = 0; i < 2; i++) {
    const w = wall(new Date(t), tz);
    t += target - Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  }
  return new Date(t);
}

/** Open start times for a lesson of this length, between from and to. */
export async function openSlots(instructorId: string, durationMinutes: number, from: Date, to: Date): Promise<string[]> {
  const a = await getAvailability(instructorId);
  if (!a.timeZone || !a.weekly.length) return [];
  const earliest = Math.max(from.getTime(), Date.now() + LEAD_HOURS * 3600_000);
  const latest = Math.min(to.getTime(), Date.now() + MAX_DAYS * 86_400_000);
  if (latest <= earliest) return [];

  // Busy: scheduled lessons, requests waiting on a picked time, and time off.
  const busy = (
    await (await db()).query<{ s: Date; e: Date }>(
      `select coalesce(l.scheduled_start, l.requested_start) as s,
              coalesce(l.scheduled_start, l.requested_start) + make_interval(mins => coalesce(t.duration_minutes, 60)) as e
         from lessons l left join lesson_types t on t.id = l.lesson_type_id
        where l.instructor_id = $1 and (l.status = 'scheduled' or (l.status = 'requested' and l.requested_start is not null))
       union all
       select starts_at, ends_at from instructor_time_off where instructor_id = $1`,
      [instructorId],
    )
  ).rows.map((b) => [b.s.getTime(), b.e.getTime()] as const);

  const out: string[] = [];
  // Walk the days in the instructor's zone.
  const first = wall(new Date(earliest), a.timeZone);
  for (let i = 0; i <= MAX_DAYS + 1; i++) {
    const noon = zonedToUtc(first.year, first.month, first.day, 12 * 60, a.timeZone);
    const day = wall(new Date(noon.getTime() + i * 86_400_000), a.timeZone);
    const dayStart = zonedToUtc(day.year, day.month, day.day, 0, a.timeZone).getTime();
    if (dayStart > latest) break;
    for (const w of a.weekly.filter((x) => x.weekday === day.weekday)) {
      for (let m = toMinutes(w.start); m + durationMinutes <= (toMinutes(w.end) || 1440); m += STEP) {
        const s = zonedToUtc(day.year, day.month, day.day, m, a.timeZone).getTime();
        const e = s + durationMinutes * 60_000;
        if (s < earliest || s > latest) continue;
        if (busy.some(([bs, be]) => s < be && e > bs)) continue;
        out.push(new Date(s).toISOString());
      }
    }
  }
  return [...new Set(out)].sort();
}

/** Throws unless start is an open slot for this lesson type's length. */
export async function assertOpenSlot(instructorId: string, durationMinutes: number, start: string): Promise<void> {
  const t = new Date(start);
  const slots = await openSlots(instructorId, durationMinutes, new Date(t.getTime() - 60_000), new Date(t.getTime() + 60_000));
  if (!slots.includes(t.toISOString())) {
    throw new HttpError(409, 'slot_taken', 'That time is no longer open. Pick another one.');
  }
}
