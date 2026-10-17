import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '../src/lib/db.js';
import { seed } from '../src/lib/seed.js';
import { as, resetDatabase } from './helpers.js';

beforeAll(resetDatabase);
afterAll(closeDb);

const count = async (sql: string) => Number((await (await db()).query(sql)).rows[0].n);

// ADMIN_EXTERNAL_IDS is 'oid-admin' in the tests, so that account is the super user.
describe('dev sample data', () => {
  it('loads once and can be re-run without duplicates', async () => {
    const first = await seed();
    expect(first.created).toBe(true);
    expect(first.accounts.map((a) => `${a.role} ${a.name}`)).toEqual([
      'instructor Michael Kathie',
      'student Sarah Farrad',
      'student Jon Augusta',
    ]);
    expect(first.accounts.every((a) => a.email.endsWith('@example.com'))).toBe(true);
    expect(first.superUser).toMatchObject({ name: 'Ken Osterhaus', externalId: 'oid-admin' });
    expect(first.superUser?.instructorKey).toMatch(/^\d{6}$/);
    const second = await seed();
    expect(second.created).toBe(false);
    expect(await count('select count(*) n from users where is_seed')).toBe(3);
    expect(await count('select count(*) n from golf_notes')).toBe(7);
    expect(await count('select count(*) n from messages')).toBe(6);
  });

  it('a test login with a seed email takes over that sample account, with its profile', async () => {
    const sarah = await as('oid-sarah-test', 'test+sarah@example.com');
    const me = (await sarah.get('me')).body;
    expect(me).toMatchObject({ displayName: 'Sarah Farrad', birthday: '1991-08-23', phone: '555-555-0102' });
    expect((await sarah.get('me/student-profile')).body.bio).toMatch(/break 100/);
    expect((await sarah.get('me/instructor')).body.instructor.displayName).toBe('Michael Kathie');
  });

  it('students see only their own notes and lessons', async () => {
    const sarah = await as('oid-sarah-test', 'test+sarah@example.com');
    const jon = await as('oid-jon-test', 'test+jon@example.com');
    const sarahNotes = (await sarah.get('me/notes')).body;
    expect(sarahNotes).toHaveLength(3);
    expect(sarahNotes.some((n: { body: string }) => /catcher|gate drill|third base/.test(n.body))).toBe(false);
    expect((await jon.get('me/notes')).body).toHaveLength(3);
    const sarahLessons = (await sarah.get('me/lessons')).body;
    expect(sarahLessons.map((l: { status: string }) => l.status).sort()).toEqual([
      'cancelled', 'completed', 'completed', 'requested', 'scheduled',
    ]);
    expect(sarahLessons.every((l: { student: { displayName: string } }) => l.student.displayName === 'Sarah Farrad')).toBe(true);
  });

  it("Michael sees both students and every lesson in his calendar", async () => {
    const { accounts } = await seed({ reset: true });
    const michael = accounts.find((a) => a.name === 'Michael Kathie')!;
    const client = await as('oid-michael-test', michael.email);
    const r = await client.post('portal/instructor', { key: michael.instructorKey });
    expect(r.status).toBe(200);
    client.setPortal(r.body.portalSession);
    const students = (await client.get('instructor/students')).body.map((s: { displayName: string }) => s.displayName);
    expect(students.sort()).toEqual(['Jon Augusta', 'Ken Osterhaus', 'Sarah Farrad']);
    expect((await client.get('instructor/lesson-types')).body).toHaveLength(4);
    expect((await client.get('instructor/lessons')).body.length).toBe(10);
  });

  it('the super user has every role and both portals', async () => {
    const { superUser } = await seed({ reset: true });
    const ken = await as('oid-admin', 'ken@example.com', 'Ken');
    const me = (await ken.get('me')).body;
    expect(me.roles).toEqual(['admin', 'instructor', 'student']);
    expect(me.displayName).toBe('Ken Osterhaus');
    expect((await ken.get('me/instructor')).body.instructor.displayName).toBe('Michael Kathie');
    expect((await ken.get('me/notes')).body[0].body).toMatch(/third base line/);
    // The reset kept Ken's key, so the seed did not issue a new one.
    expect(superUser?.instructorKey).toBeUndefined();
  });

  it('reset reloads sample data and leaves real accounts and their own data alone', async () => {
    const ken = await as('oid-admin', 'ken@example.com', 'Ken');
    await ken.post('me/notes', { body: 'My own note' });
    await ken.patch('me', { phone: '555-555-0199' });
    const r = await ken.post('manage/seed', { reset: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ created: true, removedAccounts: 3 });
    expect(await count('select count(*) n from users where is_seed')).toBe(3);
    expect(await count('select count(*) n from users where not is_seed')).toBe(1);
    const notes = (await ken.get('me/notes')).body.map((n: { body: string }) => n.body);
    expect(notes.filter((b: string) => b === 'My own note')).toHaveLength(1);
    expect(notes.filter((b: string) => /third base line/.test(b))).toHaveLength(1);
    expect((await ken.get('me')).body.phone).toBe('555-555-0199');
  });

  it('is refused outside Dev', async () => {
    process.env.BLUGREEN_ENV = 'prod';
    try {
      await expect(seed()).rejects.toMatchObject({ status: 403 });
    } finally {
      process.env.BLUGREEN_ENV = 'local';
    }
  });
});
