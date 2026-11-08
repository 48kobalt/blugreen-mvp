import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb } from '../src/lib/db.js';
import { setDirectoryForTests, type Directory, type DirectoryUser } from '../src/lib/directory.js';
import { setMailerForTests } from '../src/lib/email.js';
import { memorySecrets, setSecretsForTests } from '../src/lib/secrets.js';
import { as, resetDatabase } from './helpers.js';

/** An in-memory External ID tenant. */
function fakeDirectory() {
  const users = new Map<string, DirectoryUser & { password: string }>();
  const dir: Directory = {
    async findByEmail(email) {
      return [...users.values()].find((u) => u.email === email.toLowerCase()) ?? null;
    },
    async create({ email, displayName, password }) {
      if ([...users.values()].some((u) => u.email === email)) throw new Error('exists');
      const u = { id: randomUUID(), email: email.toLowerCase(), displayName, password };
      users.set(u.id, u);
      return u;
    },
    async update(id, ch) {
      const u = users.get(id)!;
      if (ch.displayName !== undefined) u.displayName = ch.displayName;
      if (ch.email !== undefined) u.email = ch.email;
    },
    async setPassword(id, password) {
      users.get(id)!.password = password;
    },
    async remove(id) {
      users.delete(id);
    },
  };
  return { dir, users };
}

let tenant: ReturnType<typeof fakeDirectory>;
const outbox: { to: string[]; subject: string; text: string }[] = [];

beforeAll(async () => {
  await resetDatabase();
  setMailerForTests(async (m) => {
    outbox.push(m);
    return true;
  });
});
beforeEach(() => {
  tenant = fakeDirectory();
  setDirectoryForTests(tenant.dir);
  setSecretsForTests(memorySecrets());
});
afterEach(() => {
  delete process.env.REQUIRE_ACCESS_CODE;
  process.env.BLUGREEN_ENV = 'local';
});
afterAll(async () => {
  setDirectoryForTests(undefined);
  setSecretsForTests(undefined);
  setMailerForTests(undefined);
  await closeDb();
});

// ADMIN_EXTERNAL_IDS is 'oid-admin' in the tests.
describe('the super user and the instructor portal', () => {
  it('opens instructor screens without a key; other instructors still need theirs', async () => {
    const admin = await as('oid-admin', 'ken@example.com', 'Ken');
    const me = (await admin.get('me')).body;
    expect(me).toMatchObject({ instructorPortalOpen: true, instructorKeyRequired: false });
    expect((await admin.get('instructor/students')).status).toBe(200);

    const ann = await as('oid-ann', 'ann@example.com', 'Ann');
    const annId = (await ann.get('me')).body.id;
    await admin.post(`manage/users/${annId}/instructor-key`);
    expect((await ann.get('me')).body).toMatchObject({ instructorPortalOpen: false, instructorKeyRequired: true });
    expect((await ann.get('instructor/students')).body.error.code).toBe('instructor_portal_locked');
  });
});

describe('invite codes', () => {
  it('a new account needs an unused code; existing accounts and admins do not', async () => {
    process.env.REQUIRE_ACCESS_CODE = 'true';
    const admin = await as('oid-admin');
    const made = (await admin.post('manage/access-codes', { label: 'Brother Tom' })).body;
    expect(made.code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    expect(made.status).toBe('open');

    const check = await as('nobody');
    expect((await check.call('POST', 'access-codes/check', { code: made.code.toLowerCase() })).body).toEqual({ required: true, valid: true });
    expect((await check.call('POST', 'access-codes/check', { code: 'ZZZZ-ZZZZ' })).body).toEqual({ required: true, valid: false });

    const tom = await as('oid-tom', 'tom@example.com', 'Tom');
    const refused = await tom.get('me');
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('access_code_required');

    const wrong = await tom.call('GET', 'me', undefined, { 'x-access-code': 'ZZZZ-ZZZZ' });
    expect(wrong.body.error.code).toBe('access_code_invalid');

    const ok = await tom.call('GET', 'me', undefined, { 'x-access-code': ` ${made.code.replace('-', '').toLowerCase()} ` });
    expect(ok.status).toBe(200);
    // Once in, the account needs no code again.
    expect((await tom.get('me')).status).toBe(200);

    const codes = (await admin.get('manage/access-codes')).body;
    expect(codes.required).toBe(true);
    expect(codes.codes[0]).toMatchObject({ status: 'used', label: 'Brother Tom', usedBy: { displayName: 'Tom' } });
    expect((await admin.get('manage/users?q=tom')).body[0].accessCode.label).toBe('Brother Tom');

    const sue = await as('oid-sue', 'sue@example.com', 'Sue');
    expect((await sue.call('GET', 'me', undefined, { 'x-access-code': made.code })).body.error.code).toBe('access_code_invalid');
  });

  it('a revoked code stops working; a used one cannot be revoked', async () => {
    process.env.REQUIRE_ACCESS_CODE = 'true';
    const admin = await as('oid-admin');
    const code = (await admin.post('manage/access-codes', { label: 'Cousin' })).body;
    expect((await admin.del(`manage/access-codes/${code.id}`)).status).toBe(204);
    const cousin = await as('oid-cousin');
    expect((await cousin.call('GET', 'me', undefined, { 'x-access-code': code.code })).body.error.code).toBe('access_code_invalid');
    expect((await admin.del(`manage/access-codes/${code.id}`)).status).toBe(409);
  });

  it('only admins make codes', async () => {
    const student = await as('oid-plain');
    expect((await student.post('manage/access-codes', { label: 'x' })).status).toBe(403);
  });
});

describe('admin account management', () => {
  it('creates a login and an account; the person signs in straight into it', async () => {
    process.env.REQUIRE_ACCESS_CODE = 'true';
    const admin = await as('oid-admin');
    outbox.length = 0;
    const r = await admin.post('manage/users', { email: 'Coach.Lee@example.com', displayName: 'Coach Lee', instructor: true });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ email: 'coach.lee@example.com', displayName: 'Coach Lee', hasLogin: true, roles: ['instructor', 'student'] });
    expect(r.body.instructorKey).toMatch(/^\d{6}$/);
    expect(outbox.map((m) => m.subject)).toEqual(['Your BluGreen AI account is ready', 'Your BluGreen instructor key']);

    const login = await tenant.dir.findByEmail('coach.lee@example.com');
    expect(login?.displayName).toBe('Coach Lee');
    // No invite code needed: the admin made the account.
    const lee = await as(login!.id, 'coach.lee@example.com');
    expect((await lee.get('me')).body).toMatchObject({ id: r.body.user.id, roles: ['instructor', 'student'] });
    expect((await lee.post('portal/instructor', { key: r.body.instructorKey })).status).toBe(200);

    expect((await admin.post('manage/users', { email: 'coach.lee@example.com', displayName: 'Again' })).status).toBe(409);
  });

  it('renames and re-addresses the account and its login together', async () => {
    const admin = await as('oid-admin');
    const id = (await admin.post('manage/users', { email: 'jo@example.com', displayName: 'Jo', notify: false })).body.user.id;
    const r = await admin.patch(`manage/users/${id}`, { displayName: 'Jo Smith', email: 'jo.smith@example.com', admin: true });
    expect(r.body).toMatchObject({ displayName: 'Jo Smith', email: 'jo.smith@example.com', roles: ['admin', 'student'] });
    expect(await tenant.dir.findByEmail('jo.smith@example.com')).toMatchObject({ displayName: 'Jo Smith' });
    expect((await admin.patch(`manage/users/${id}`, { email: 'coach.lee@example.com' })).status).toBe(409);
  });

  it('removes the account and its login, but never your own or a configured admin', async () => {
    const admin = await as('oid-admin');
    const adminId = (await admin.get('me')).body.id;
    const made = (await admin.post('manage/users', { email: 'gone@example.com', displayName: 'Gone', notify: false })).body.user;
    const r = await admin.del(`manage/users/${made.id}`);
    expect(r.body).toEqual({ removed: true, loginRemoved: true });
    expect(await tenant.dir.findByEmail('gone@example.com')).toBeNull();
    expect((await admin.get('manage/users?q=gone')).body).toEqual([]);
    expect((await admin.del(`manage/users/${adminId}`)).status).toBe(403);
    expect((await admin.patch(`manage/users/${adminId}`, { admin: false })).status).toBe(403);
  });

  it('can keep the login when removing only the account', async () => {
    const admin = await as('oid-admin');
    const made = (await admin.post('manage/users', { email: 'keep@example.com', displayName: 'Keep', notify: false })).body.user;
    expect((await admin.del(`manage/users/${made.id}?keepLogin=true`)).body).toEqual({ removed: true, loginRemoved: false });
    expect(await tenant.dir.findByEmail('keep@example.com')).not.toBeNull();
  });
});

describe('Dev test logins for the sample people', () => {
  it('creates email logins with visible passwords and attaches the sample accounts to them', async () => {
    const admin = await as('oid-admin');
    await admin.post('manage/seed', { reset: true });
    const before = (await admin.get('manage/test-logins')).body;
    expect(before.people.map((p: { key: string }) => p.key)).toEqual(['michael', 'sarah', 'jon']);
    expect(before.people[0].login).toBeNull();

    const made = (await admin.post('manage/test-logins')).body.people;
    expect(made[0]).toMatchObject({ name: 'Michael Kathie', role: 'instructor', email: 'test+michael@example.com', account: { linked: true } });
    expect(made[0].login.password).toMatch(/^.{19}$/);
    expect(tenant.users.size).toBe(3);

    // Signing in as Michael's login lands on Michael's sample account, with his students.
    const michaelLogin = (await tenant.dir.findByEmail('test+michael@example.com'))!;
    expect(tenant.users.get(michaelLogin.id)!.password).toBe(made[0].login.password);
    const michael = await as(michaelLogin.id, 'test+michael@example.com');
    expect((await michael.get('me')).body.displayName).toBe('Michael Kathie');
    expect((await michael.get('me/contacts')).body.map((c: { displayName: string }) => c.displayName)).toContain('Sarah Farrad');

    // Running it again creates nothing new and keeps the passwords.
    const again = (await admin.post('manage/test-logins')).body.people;
    expect(again[0].login.password).toBe(made[0].login.password);
    expect(tenant.users.size).toBe(3);

    const reset = (await admin.post('manage/test-logins/sarah/password')).body.people;
    expect(reset[1].login.password).not.toBe(made[1].login.password);
    expect(tenant.users.get((await tenant.dir.findByEmail('test+sarah@example.com'))!.id)!.password).toBe(reset[1].login.password);
  });

  it('a sample-data reset re-attaches the reloaded accounts to the same logins', async () => {
    const admin = await as('oid-admin');
    await admin.post('manage/seed', { reset: true });
    await admin.post('manage/test-logins');
    const sarahLogin = (await tenant.dir.findByEmail('test+sarah@example.com'))!;
    await admin.post('manage/seed', { reset: true });
    const sarah = await as(sarahLogin.id, 'whatever@example.com');
    expect((await sarah.get('me')).body.displayName).toBe('Sarah Farrad');
    expect((await sarah.get('me/instructor')).body.instructor.displayName).toBe('Michael Kathie');
  });

  it('do not exist outside Dev', async () => {
    const admin = await as('oid-admin');
    process.env.BLUGREEN_ENV = 'prod';
    expect((await admin.get('manage/test-logins')).body.error.code).toBe('dev_only');
  });
});
