import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '../src/lib/db.js';
import { setMailerForTests } from '../src/lib/email.js';
import { invoke } from '../src/lib/http.js';
import { setPushForTests } from '../src/lib/notifications.js';
import { as, resetDatabase } from './helpers.js';

type Client = Awaited<ReturnType<typeof as>>;
const outbox: { to: string[]; subject: string; text: string }[] = [];
const pushed: { endpoint: string; payload: string }[] = [];

async function instructor(oid: string, name: string, admin: Client) {
  const client = await as(oid, `${oid}@example.com`, name);
  const id = (await client.get('me')).body.id as string;
  const key = (await admin.post(`manage/users/${id}/instructor-key`)).body.instructorKey;
  client.setPortal((await client.post('portal/instructor', { key })).body.portalSession);
  await client.put('instructor/availability', {
    timeZone: 'America/Chicago',
    weekly: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '07:00', end: '19:00' })),
  });
  return { client, id };
}

let admin: Client;
let alex: { client: Client; id: string };
let blair: { client: Client; id: string };
let sam: Client;
let samId: string;
let lessonType: string;

beforeAll(async () => {
  await resetDatabase();
  setMailerForTests(async (m) => {
    outbox.push(m);
    return true;
  });
  setPushForTests({
    async send(sub, payload) {
      pushed.push({ endpoint: sub.endpoint, payload });
      return sub.endpoint.includes('gone') ? 'gone' : 'ok';
    },
  });
  admin = await as('oid-admin');
  await admin.get('me');
  alex = await instructor('oid-alex', 'Alex Rivera', admin);
  blair = await instructor('oid-blair', 'Blair Kim', admin);
  lessonType = (await alex.client.post('instructor/lesson-types', { title: 'Putting', durationMinutes: 60 })).body.id;
  sam = await as('oid-sam', 'sam@example.com', 'Sam Student');
  samId = (await sam.get('me')).body.id;
});
afterAll(async () => {
  setMailerForTests(undefined);
  setPushForTests(undefined);
  await closeDb();
});

const titles = async (c: Client) => (await c.get('me/notifications')).body.items.map((n: { title: string }) => n.title);

describe('notifications (N1, N2)', () => {
  it('a join request, acceptance, lesson request and message each notify the other person', async () => {
    await sam.put('me/instructor', { instructorId: alex.id });
    expect(await titles(alex.client)).toContain('Sam Student asked to be your student');
    await alex.client.patch(`instructor/students/${samId}`, { status: 'active' });
    expect(await titles(sam)).toContain('Alex Rivera accepted you as a student');

    const start = (await sam.get(`instructors/${alex.id}/open-times?lessonTypeId=${lessonType}`)).body.starts[0];
    const lesson = (await sam.post('me/lessons', { lessonTypeId: lessonType, requestedStart: start })).body;
    const req = (await alex.client.get('me/notifications')).body.items[0];
    expect(req).toMatchObject({ kind: 'lesson', title: 'Sam Student requested a lesson', link: '/instructor/lessons', readAt: null });
    expect(req.body).toMatch(/^Putting, .* C[DS]T$/);

    await alex.client.patch(`instructor/lessons/${lesson.id}`, { status: 'scheduled' });
    expect((await titles(sam))[0]).toBe('Alex Rivera scheduled your lesson');
    await sam.patch(`me/lessons/${lesson.id}`, { status: 'cancelled' });
    expect((await titles(alex.client))[0]).toBe('Sam Student cancelled a lesson');

    await sam.post('me/messages', { to: alex.id, body: 'See you Saturday' });
    const msg = (await alex.client.get('me/notifications')).body.items[0];
    expect(msg).toMatchObject({ kind: 'message', title: 'New message from Sam Student', body: 'See you Saturday', link: `/instructor/messages?with=${samId}` });
  });

  it('lists unread and marks read', async () => {
    const before = (await alex.client.get('me/notifications')).body;
    expect(before.unread).toBeGreaterThan(0);
    await alex.client.post('me/notifications/read', {});
    expect((await alex.client.get('me/notifications')).body.unread).toBe(0);
  });

  it('respects the person\'s settings, and pushes to their devices, dropping dead ones', async () => {
    await sam.post('me/push', { endpoint: 'https://push.example/one', keys: { p256dh: 'k', auth: 'a' } });
    await sam.post('me/push', { endpoint: 'https://push.example/gone', keys: { p256dh: 'k', auth: 'a' } });
    pushed.length = 0;
    await alex.client.post('me/messages', { to: samId, body: 'Bring your putter' });
    expect(pushed.map((p) => p.endpoint).sort()).toEqual(['https://push.example/gone', 'https://push.example/one']);
    expect(JSON.parse(pushed[0].payload)).toMatchObject({ title: 'New message from Alex Rivera', link: `/student/messages?with=${alex.id}` });
    const left = await (await db()).query('select endpoint from push_subscriptions where user_id = $1', [samId]);
    expect(left.rows.map((r) => r.endpoint)).toEqual(['https://push.example/one']);

    await sam.patch('me/settings', { notifyMessages: false });
    const count = (await sam.get('me/notifications')).body.items.length;
    await alex.client.post('me/messages', { to: samId, body: 'Quiet now?' });
    expect((await sam.get('me/notifications')).body.items.length).toBe(count);
    await sam.patch('me/settings', { notifyMessages: true });
  });
});

describe('time off (ST4)', () => {
  it('removes those times from what students can pick', async () => {
    const before = (await sam.get(`instructors/${alex.id}/open-times?lessonTypeId=${lessonType}`)).body.starts as string[];
    const day = before[0].slice(0, 10);
    await alex.client.post('instructor/time-off', { startsAt: `${day}T00:00:00Z`, endsAt: `${day}T23:59:00Z`, note: 'Tournament' });
    const after = (await sam.get(`instructors/${alex.id}/open-times?lessonTypeId=${lessonType}`)).body.starts as string[];
    expect(after.some((s) => s.startsWith(day))).toBe(false);
    expect(after.length).toBeLessThan(before.length);
  });
});

describe('invitations (IN1, IN2)', () => {
  it('an email invitation is sent, can be resent and cancelled', async () => {
    outbox.length = 0;
    const inv = (await alex.client.post('instructor/invitations', { method: 'email', email: 'new@example.com', note: 'See you on the range' })).body;
    expect(inv).toMatchObject({ method: 'email', status: 'pending', link: expect.stringMatching(/\/join\/[2-9A-HJ-NP-Z]{10}$/) });
    expect(outbox[0]).toMatchObject({ to: ['new@example.com'], subject: 'Alex Rivera invited you to BluGreen AI' });
    expect(outbox[0].text).toContain(inv.link);
    await alex.client.post(`instructor/invitations/${inv.id}/resend`);
    expect(outbox).toHaveLength(2);
    await alex.client.del(`instructor/invitations/${inv.id}`);
    expect((await alex.client.get('instructor/invitations')).body[0].status).toBe('cancelled');
    expect((await invoke('GET', `invitations/${inv.token}`)).body).toMatchObject({ valid: false });
  });

  it('a new person signs up through a QR invitation without an invite code and is connected at once', async () => {
    process.env.REQUIRE_ACCESS_CODE = 'true';
    const inv = (await alex.client.post('instructor/invitations', { method: 'qr' })).body;
    expect((await invoke('GET', `invitations/${inv.token}`)).body).toMatchObject({ valid: true, instructor: { displayName: 'Alex Rivera' } });
    const newbie = await as('oid-newbie', 'newbie@example.com', 'New Golfer');
    expect((await newbie.get('me')).body.error.code).toBe('access_code_required');
    expect((await newbie.call('GET', 'me', undefined, { 'x-invite-token': inv.token.toLowerCase() })).status).toBe(200);
    expect((await newbie.post(`invitations/${inv.token}/accept`)).status).toBe(200);
    expect((await newbie.get('me/instructor')).body).toMatchObject({ status: 'active', instructor: { displayName: 'Alex Rivera' } });
    expect((await titles(alex.client))[0]).toBe('New Golfer accepted your invitation');
    // Used once.
    expect((await (await as('oid-late')).post(`invitations/${inv.token}/accept`)).status).toBe(403);
    delete process.env.REQUIRE_ACCESS_CODE;
  });
});

describe('removing and transferring students (IN4, IN5)', () => {
  it('a transfer needs the student and the new instructor; history is hidden unless shared', async () => {
    const note = await alex.client.post(`instructor/students/${samId}/notes`, { body: 'Private chipping note from Alex' });
    expect(note.status).toBe(201);
    const t = (await alex.client.post(`instructor/students/${samId}/transfer`, { toInstructorId: blair.id })).body;
    expect(t).toMatchObject({ status: 'pending', to: { displayName: 'Blair Kim' } });
    expect((await titles(sam))[0]).toBe('Alex Rivera suggests Blair Kim as your instructor');
    expect((await blair.client.get('instructor/transfers')).body).toHaveLength(1);

    // Student accepts without sharing history; nothing changes until Blair accepts.
    await sam.post(`me/transfer/${t.id}`, { accept: true, shareHistory: false });
    expect((await sam.get('me/instructor')).body.instructor.displayName).toBe('Alex Rivera');
    await blair.client.post(`instructor/transfers/${t.id}`, { accept: true });
    expect((await sam.get('me/instructor')).body.instructor.displayName).toBe('Blair Kim');

    // Blair can't see Alex's note; Alex has no access any more.
    const seen = (await blair.client.get(`instructor/students/${samId}/notes`)).body;
    expect(seen.some((n: { body: string }) => n.body.includes('Private chipping note'))).toBe(false);
    expect((await alex.client.get(`instructor/students/${samId}/notes`)).status).toBe(404);
    // The student still has it.
    expect((await sam.get('me/notes')).body.some((n: { body: string }) => n.body.includes('Private chipping note'))).toBe(true);
  });

  it('removing a student cancels open lessons, tells them, and leaves their notes', async () => {
    const start = (await sam.get(`instructors/${blair.id}/open-times?lessonTypeId=${(await blair.client.post('instructor/lesson-types', { title: 'Driving', durationMinutes: 30 })).body.id}`)).body.starts[0];
    const types = (await sam.get(`instructors/${blair.id}`)).body.lessonTypes;
    const lesson = (await sam.post('me/lessons', { lessonTypeId: types[0].id, requestedStart: start })).body;
    await blair.client.del(`instructor/students/${samId}`);
    expect((await sam.get(`me/lessons/${lesson.id}`)).body.status).toBe('declined');
    expect((await titles(sam))[0]).toBe('Blair Kim is no longer your instructor');
    expect((await blair.client.get('instructor/students')).body).toEqual([]);
    expect((await sam.get('me/notes')).body.length).toBeGreaterThan(0);
  });
});

describe('calendar feed (C2)', () => {
  it('a private link shows the person\'s lessons, keeps one event per lesson, and can be turned off', async () => {
    await sam.put('me/instructor', { instructorId: alex.id });
    await alex.client.patch(`instructor/students/${samId}`, { status: 'active' });
    const lesson = (await alex.client.post('instructor/lessons', { studentId: samId, lessonTypeId: lessonType, scheduledStart: '2026-12-05T15:00:00Z', location: 'Range, bay 3' })).body;
    const { url } = (await sam.post('me/calendar-link')).body;
    const token = url.split('/calendar/')[1];
    const feed = await invoke('GET', `calendar/${token}`);
    expect(feed.status).toBe(200);
    const ics = Buffer.from(feed.body).toString();
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain(`UID:${lesson.id}@blugreen.ai`);
    expect(ics).toContain('DTSTART:20261205T150000Z');
    expect(ics).toContain('DTEND:20261205T160000Z');
    expect(ics).toContain('SUMMARY:Putting with Alex Rivera');
    expect(ics).toContain('LOCATION:Range\\, bay 3');

    await alex.client.patch(`instructor/lessons/${lesson.id}`, { status: 'cancelled' });
    const after = Buffer.from((await invoke('GET', `calendar/${token}`)).body).toString();
    expect(after.match(new RegExp(`UID:${lesson.id}`, 'g'))).toHaveLength(1);
    expect(after).toContain('STATUS:CANCELLED');

    await sam.del('me/calendar-link');
    expect((await invoke('GET', `calendar/${token}`)).status).toBe(404);
  });
});
