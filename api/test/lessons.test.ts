import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '../src/lib/db.js';
import { as, resetDatabase } from './helpers.js';

beforeAll(resetDatabase);
afterAll(closeDb);

type Client = Awaited<ReturnType<typeof as>>;

async function instructor(oid: string, name: string, admin: Client) {
  const client = await as(oid, `${oid}@example.com`, name);
  const id = (await client.get('me')).body.id as string;
  const key = (await admin.post(`manage/users/${id}/instructor-key`)).body.instructorKey;
  client.setPortal((await client.post('portal/instructor', { key })).body.portalSession);
  return { client, id };
}

/** Teaches every day, 6 am to 8 pm UTC. */
const ALL_WEEK = { timeZone: 'UTC', weekly: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '06:00', end: '20:00' })) };

describe('students, instructors, lessons and notes', () => {
  let alex: { client: Client; id: string };
  let blair: { client: Client; id: string };
  let jo: Client;
  let joId: string;
  let shortGame: string;
  let lessonId: string;
  let picked: string;

  beforeAll(async () => {
    const admin = await as('oid-admin');
    await admin.get('me');
    alex = await instructor('oid-alex', 'Alex Rivera', admin);
    blair = await instructor('oid-blair', 'Blair Kim', admin);
    jo = await as('oid-jo', 'jo@example.com', 'Jo Student');
    joId = (await jo.get('me')).body.id;
  });

  it('instructors build a profile, catalogue and weekly hours', async () => {
    const p = await alex.client.put('instructor/profile', {
      bio: 'Short game',
      location: 'Lions Municipal',
      city: 'Austin',
      region: 'TX',
      specialties: ['putting', 'chipping'],
      listed: true,
    });
    expect(p.body).toMatchObject({ location: 'Lions Municipal', city: 'Austin', listed: true, specialties: ['putting', 'chipping'] });
    const t = await alex.client.post('instructor/lesson-types', { title: 'Short game', durationMinutes: 45, priceCents: 7500 });
    expect(t.status).toBe(201);
    shortGame = t.body.id;
    const patched = await alex.client.patch(`instructor/lesson-types/${shortGame}`, { description: 'Chips and pitches' });
    expect(patched.body).toMatchObject({ title: 'Short game', description: 'Chips and pitches', priceCents: 7500 });
    expect((await blair.client.patch(`instructor/lesson-types/${shortGame}`, { title: 'Mine' })).status).toBe(404);
    const hours = await alex.client.put('instructor/availability', ALL_WEEK);
    expect(hours.body.weekly).toHaveLength(7);
    expect((await alex.client.put('instructor/availability', { timeZone: 'Mars/Base', weekly: [] })).status).toBe(400);
  });

  it('students find listed instructors by name, place or focus (ST1)', async () => {
    expect((await jo.get('instructors?q=alex')).body.map((i: { id: string }) => i.id)).toEqual([alex.id]);
    expect((await jo.get('instructors?q=austin')).body.map((i: { id: string }) => i.id)).toEqual([alex.id]);
    expect((await jo.get('instructors?focus=putting')).body.map((i: { id: string }) => i.id)).toEqual([alex.id]);
    expect((await jo.get('instructors?focus=driving')).body).toEqual([]);
    // Blair has not chosen to be listed.
    expect((await jo.get('instructors?q=blair')).body).toEqual([]);
    const detail = (await jo.get(`instructors/${alex.id}`)).body;
    expect(detail).toMatchObject({ city: 'Austin', region: 'TX', sharesAvailability: true });
    expect(detail.lessonTypes.map((t: { title: string }) => t.title)).toEqual(['Short game']);
    expect(JSON.stringify(detail)).not.toMatch(/key/i);
  });

  it('a student picks a lesson and an open time; nothing else (ST2, ST4)', async () => {
    const open = (await jo.get(`instructors/${alex.id}/open-times?lessonTypeId=${shortGame}`)).body;
    expect(open.durationMinutes).toBe(45);
    expect(open.starts.length).toBeGreaterThan(10);
    // At least 12 hours ahead, on the half hour.
    expect(new Date(open.starts[0]).getTime()).toBeGreaterThan(Date.now() + 11.9 * 3600_000);
    expect(open.starts.every((s: string) => /T\d\d:(00|30):00\.000Z$/.test(s))).toBe(true);
    picked = open.starts[3];

    // Not their instructor yet: no request.
    expect((await jo.post('me/lessons', { lessonTypeId: shortGame, requestedStart: picked })).status).toBe(404);
    // Ask to join and pick the first lesson together.
    const joined = await jo.put('me/instructor', { instructorId: alex.id, lesson: { lessonTypeId: shortGame, requestedStart: picked, note: 'Chipping' } });
    expect(joined.body.status).toBe('pending');
    const mine = (await jo.get('me/lessons')).body;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ status: 'requested', lessonType: { title: 'Short game' } });
    expect(new Date(mine[0].requestedStart).toISOString()).toBe(picked);
    lessonId = mine[0].id;

    // That time is now taken; a time outside the open hours is refused; a time is required.
    expect((await jo.post('me/lessons', { lessonTypeId: shortGame, requestedStart: picked })).body.error.code).toBe('slot_taken');
    expect((await jo.post('me/lessons', { lessonTypeId: shortGame, requestedStart: '2027-01-01T03:00:00Z' })).status).toBe(409);
    expect((await jo.post('me/lessons', { lessonTypeId: shortGame })).status).toBe(400);
    expect((await jo.get(`instructors/${alex.id}/open-times?lessonTypeId=${shortGame}`)).body.starts).not.toContain(picked);

    // Only that instructor can see and accept the student.
    expect((await blair.client.patch(`instructor/students/${joId}`, { status: 'active' })).status).toBe(404);
    expect((await alex.client.get('instructor/students?status=pending')).body).toHaveLength(1);
    expect((await alex.client.get(`instructor/students/${joId}/notes`)).status).toBe(409);
    expect((await alex.client.patch(`instructor/students/${joId}`, { status: 'active' })).body.status).toBe('active');
  });

  it('a student has one instructor at a time', async () => {
    expect((await jo.put('me/instructor', { instructorId: joId })).status).toBe(400);
    // Asking the same instructor again changes nothing.
    expect((await jo.put('me/instructor', { instructorId: alex.id })).body.status).toBe('active');
  });

  it('the instructor schedules at the picked time, then moves and completes the lesson', async () => {
    const s = await alex.client.patch(`instructor/lessons/${lessonId}`, { status: 'scheduled', location: 'Green 2' });
    expect(s.body).toMatchObject({ status: 'scheduled', location: 'Green 2' });
    expect(new Date(s.body.scheduledStart).toISOString()).toBe(picked);
    const moved = await alex.client.patch(`instructor/lessons/${lessonId}`, { status: 'scheduled', scheduledStart: '2026-11-01T15:00:00Z' });
    expect(new Date(moved.body.scheduledStart).toISOString()).toBe('2026-11-01T15:00:00.000Z');
    expect((await blair.client.patch(`instructor/lessons/${lessonId}`, { status: 'completed' })).status).toBe(404);
    expect((await alex.client.patch(`instructor/lessons/${lessonId}`, { status: 'completed' })).body.status).toBe('completed');
    expect((await alex.client.patch(`instructor/lessons/${lessonId}`, { status: 'scheduled' })).status).toBe(409);
    expect((await jo.patch(`me/lessons/${lessonId}`, { status: 'cancelled' })).status).toBe(409);
  });

  it('notes are shared between the student and their instructor only', async () => {
    const coachNote = await alex.client.post(`instructor/students/${joId}/notes`, {
      body: 'Ball position middle, hands ahead.',
      source: 'speech',
      lessonId,
    });
    expect(coachNote.status).toBe(201);
    const mine = await jo.post('me/notes', { body: 'Felt better.', lessonId });
    expect(mine.status).toBe(201);

    const seenByStudent = (await jo.get(`me/notes?lessonId=${lessonId}`)).body;
    expect(seenByStudent.map((n: { body: string }) => n.body).sort()).toEqual(['Ball position middle, hands ahead.', 'Felt better.']);
    expect((await alex.client.get(`instructor/students/${joId}/notes`)).body).toHaveLength(2);
    expect((await blair.client.get(`instructor/students/${joId}/notes`)).status).toBe(404);

    // Only the author edits or deletes a note.
    expect((await jo.patch(`me/notes/${coachNote.body.id}`, { body: 'changed' })).status).toBe(404);
    expect((await jo.patch(`me/notes/${mine.body.id}`, { body: 'Felt much better.' })).body.body).toBe('Felt much better.');
    expect((await jo.del(`me/notes/${mine.body.id}`)).status).toBe(204);

    // A note cannot point at someone else's lesson.
    const other = await as('oid-other');
    await other.get('me');
    expect((await other.post('me/notes', { body: 'x', lessonId })).status).toBe(404);
  });

  it('instructors book lessons directly for their students', async () => {
    const r = await alex.client.post('instructor/lessons', {
      studentId: joId,
      lessonTypeId: shortGame,
      scheduledStart: '2026-11-08T15:00:00-06:00',
    });
    expect(r.status).toBe(201);
    expect((await jo.get('me/lessons')).body).toHaveLength(2);
    expect((await blair.client.post('instructor/lessons', { studentId: joId, scheduledStart: '2026-11-08T15:00:00Z' })).status).toBe(404);
  });
});
