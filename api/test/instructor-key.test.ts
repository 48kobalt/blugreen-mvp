import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '../src/lib/db.js';
import { as, resetDatabase } from './helpers.js';

beforeAll(resetDatabase);
afterAll(closeDb);

describe('instructor key and portal switching', async () => {
  const admin = await as('oid-admin', 'ken@example.com', 'Ken');
  const coach = await as('oid-coach', 'coach@example.com', 'Coach Sam');
  let coachId: string;
  let key: string;

  beforeAll(async () => {
    await admin.get('me');
    coachId = (await coach.get('me')).body.id;
  });

  it('a student without a key cannot open the instructor portal', async () => {
    const r = await coach.post('portal/instructor', { key: '123456' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('no_instructor_key');
    expect((await coach.get('instructor/profile')).body.error.code).toBe('not_instructor');
  });

  it('only an admin issues keys', async () => {
    expect((await coach.post(`manage/users/${coachId}/instructor-key`)).status).toBe(403);
    const r = await admin.post(`manage/users/${coachId}/instructor-key`);
    expect(r.status).toBe(200);
    key = r.body.instructorKey;
    expect(key).toMatch(/^\d{6}$/);
    const me = (await coach.get('me')).body;
    expect(me.roles).toEqual(['instructor', 'student']);
    expect(me.instructorKey).toEqual({ issued: true, lockedUntil: null });
  });

  it('instructor endpoints need the key even with the role', async () => {
    const r = await coach.get('instructor/profile');
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('instructor_portal_locked');
    coach.setPortal('made-up-token');
    expect((await coach.get('instructor/profile')).status).toBe(403);
    coach.setPortal(undefined);
  });

  it('locks after 5 wrong keys, even when guessed in parallel', async () => {
    const wrong = key === '000000' ? '111111' : '000000';
    const results = await Promise.all(Array.from({ length: 8 }, () => coach.post('portal/instructor', { key: wrong })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 403)).toHaveLength(4);
    expect(statuses.filter((s) => s === 423)).toHaveLength(4);
    const remaining = results.filter((r) => r.status === 403).map((r) => r.body.error.details.attemptsRemaining);
    expect(remaining.sort()).toEqual([1, 2, 3, 4]);
    // The right key does not help while locked.
    expect((await coach.post('portal/instructor', { key })).status).toBe(423);
  });

  it('an admin unlock lets the right key in', async () => {
    expect((await admin.post(`manage/users/${coachId}/instructor-key/unlock`)).status).toBe(204);
    const r = await coach.post('portal/instructor', { key });
    expect(r.status).toBe(200);
    coach.setPortal(r.body.portalSession);
    expect((await coach.get('instructor/profile')).status).toBe(200);
    expect((await coach.get('me')).body.instructorPortalOpen).toBe(true);
  });

  it('switching back to student closes the instructor session', async () => {
    expect((await coach.del('portal/instructor')).status).toBe(204);
    expect((await coach.get('instructor/profile')).status).toBe(403);
    // Student endpoints never need the key.
    expect((await coach.get('me/lessons')).status).toBe(200);
  });

  it('a reset key replaces the old one and ends open sessions', async () => {
    const opened = await coach.post('portal/instructor', { key });
    coach.setPortal(opened.body.portalSession);
    const reset = await admin.post(`manage/users/${coachId}/instructor-key`);
    const newKey = reset.body.instructorKey;
    expect((await coach.get('instructor/profile')).status).toBe(403);
    if (newKey !== key) expect((await coach.post('portal/instructor', { key })).status).toBe(403);
    const r = await coach.post('portal/instructor', { key: newKey });
    expect(r.status).toBe(200);
    key = newKey;
  });

  it('revoking removes the instructor role', async () => {
    expect((await admin.del(`manage/users/${coachId}/instructor-key`)).status).toBe(204);
    expect((await coach.get('me')).body.roles).toEqual(['student']);
    expect((await coach.post('portal/instructor', { key })).body.error.code).toBe('no_instructor_key');
    const users = (await admin.get('manage/users?q=coach')).body;
    expect(users).toHaveLength(1);
    expect(users[0].instructorKey).toBeNull();
  });
});
