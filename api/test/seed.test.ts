import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '../src/lib/db.js';
import { seed } from '../src/lib/seed.js';
import { as, resetDatabase } from './helpers.js';

beforeAll(resetDatabase);
afterAll(closeDb);

const count = async (sql: string) => Number((await (await db()).query(sql)).rows[0].n);

describe('dev sample data', () => {
  it('loads once and can be re-run without duplicates', async () => {
    const first = await seed();
    expect(first.created).toBe(true);
    expect(first.accounts.filter((a) => a.role === 'instructor')).toHaveLength(2);
    expect(first.accounts.filter((a) => a.role === 'student')).toHaveLength(4);
    expect(first.accounts.every((a) => a.email.endsWith('@example.com'))).toBe(true);
    const second = await seed();
    expect(second.created).toBe(false);
    expect(await count('select count(*) n from users where is_seed')).toBe(6);
    expect(await count('select count(*) n from golf_notes')).toBeGreaterThan(0);
  });

  it('a test login with a seed email takes over that sample account', async () => {
    const jamie = await as('oid-jamie-test', 'test+jamie@example.com');
    const me = (await jamie.get('me')).body;
    expect(me.displayName).toBe('Jamie Chen');
    expect((await jamie.get('me/notes')).body.length).toBeGreaterThan(0);
    expect((await jamie.get('me/instructor')).body.instructor.displayName).toBe('Alex Rivera');
  });

  it('seed instructors can open the portal with the printed key', async () => {
    const { accounts } = await seed({ reset: true });
    const alex = accounts.find((a) => a.name === 'Alex Rivera')!;
    const client = await as('oid-alex-test', alex.email);
    const r = await client.post('portal/instructor', { key: alex.instructorKey });
    expect(r.status).toBe(200);
    client.setPortal(r.body.portalSession);
    expect((await client.get('instructor/students')).body).toHaveLength(2);
  });

  it('reset reloads sample data and leaves real accounts alone', async () => {
    const ken = await as('oid-admin', 'ken@example.com', 'Ken');
    await ken.get('me');
    await ken.post('me/notes', { body: 'My own note' });
    const r = await ken.post('manage/seed', { reset: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ created: true, removedAccounts: 6 });
    expect(await count('select count(*) n from users where is_seed')).toBe(6);
    expect((await ken.get('me/notes')).body.map((n: { body: string }) => n.body)).toEqual(['My own note']);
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
