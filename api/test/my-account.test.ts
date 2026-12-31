import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { memoryBlobs, setUploadsForTests } from '../src/lib/blobs.js';
import { closeDb, db } from '../src/lib/db.js';
import { setDirectoryForTests, type Directory } from '../src/lib/directory.js';
import { setMailerForTests } from '../src/lib/email.js';
import { invoke } from '../src/lib/http.js';
import { seed } from '../src/lib/seed.js';
import { as, resetDatabase, token } from './helpers.js';

const outbox: { to: string[]; subject: string; text: string }[] = [];
const logins = new Map<string, { email: string }>();
const dir: Directory = {
  findByEmail: async (e) => {
    const hit = [...logins].find(([, v]) => v.email === e);
    return hit ? { id: hit[0], email: hit[1].email, displayName: '' } : null;
  },
  create: async ({ email }) => {
    const id = randomUUID();
    logins.set(id, { email });
    return { id, email, displayName: '' };
  },
  update: async (id, ch) => {
    if (ch.email) logins.get(id)!.email = ch.email;
  },
  setPassword: async () => {},
  remove: async (id) => void logins.delete(id),
};
let blobs: ReturnType<typeof memoryBlobs>;

beforeAll(async () => {
  await resetDatabase();
  setDirectoryForTests(dir);
  setMailerForTests(async (m) => {
    outbox.push(m);
    return true;
  });
});
beforeEach(() => {
  blobs = memoryBlobs();
  setUploadsForTests(blobs);
});
afterAll(async () => {
  setDirectoryForTests(undefined);
  setMailerForTests(undefined);
  setUploadsForTests(undefined);
  await closeDb();
});

describe('adults only (A2)', () => {
  it('a new account gives its date of birth; under 18 is refused everywhere after', async () => {
    const teen = await as('oid-teen', 'teen@example.com', 'Teen');
    expect((await teen.get('me')).body.birthday).toBeNull();
    const tooYoung = new Date();
    tooYoung.setFullYear(tooYoung.getFullYear() - 16);
    const r = await teen.post('me/age', { birthday: tooYoung.toISOString().slice(0, 10) });
    expect(r.body.error.code).toBe('account_blocked');
    expect((await teen.get('me')).body.error.code).toBe('account_blocked');
    expect((await teen.post('coach/ask', { question: 'hi' })).status).toBe(403);

    const adult = await as('oid-adult', 'adult@example.com', 'Adult');
    expect((await adult.post('me/age', { birthday: '1990-02-03' })).body).toEqual({ accepted: true });
    expect((await adult.get('me')).body.birthday).toBe('1990-02-03');
    expect((await adult.post('me/age', { birthday: '120000-01-01' })).status).toBe(400);
  });
});

describe('profile photo (P1)', () => {
  it('stores it privately and shows it only to people allowed to see it', async () => {
    await seed();
    const sarah = await as('oid-sarah', 'test+sarah@example.com');
    const jon = await as('oid-jon', 'test+jon@example.com');
    const michael = await as('oid-michael', 'test+michael@example.com');
    const sarahId = (await sarah.get('me')).body.id;
    const michaelId = (await michael.get('me')).body.id;
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

    const put = await sarah.call('PUT', 'me/photo', undefined, {}) ;
    expect(put.status).toBe(415); // no image sent
    const bearer = await token('oid-sarah', { email: 'test+sarah@example.com' });
    const up = await invoke('PUT', 'me/photo', { headers: { authorization: `Bearer ${bearer}` }, raw: { data: jpeg, contentType: 'image/jpeg' } });
    expect(up.status).toBe(200);
    expect((await sarah.get('me')).body.photoUpdatedAt).toBeTruthy();

    const own = await sarah.get(`people/${sarahId}/photo`);
    expect(own.status).toBe(200);
    expect(Buffer.from(own.body)).toEqual(jpeg);
    expect(own.headers?.['Content-Type']).toBe('image/jpeg');
    // Her instructor sees it; another student does not.
    expect((await michael.get(`people/${sarahId}/photo`)).status).toBe(200);
    expect((await jon.get(`people/${sarahId}/photo`)).status).toBe(404);

    const big = await invoke('PUT', 'me/photo', {
      headers: { authorization: `Bearer ${bearer}` },
      raw: { data: Buffer.alloc(2 * 1024 * 1024 + 1), contentType: 'image/png' },
    });
    expect(big.status).toBe(413);
    // Instructors' photos show to everyone (the catalogue).
    expect((await jon.get(`people/${michaelId}/photo`)).status).toBe(404); // none uploaded yet
    await sarah.del('me/photo');
    expect(blobs.size()).toBe(0);
  });
});

describe('changing the sign-in email (P2)', () => {
  it('needs the codes sent to the new and the current address, changes the login, and tells the old address', async () => {
    const id = (await dir.create({ email: 'old@example.com', displayName: 'Pat', password: 'x' })).id;
    const pat = await as(id, 'old@example.com', 'Pat');
    await pat.get('me');
    outbox.length = 0;
    expect((await pat.post('me/email/start', { email: 'New@Example.com' })).body).toEqual({
      sentTo: 'new@example.com',
      currentSentTo: 'old@example.com',
    });
    const toNew = outbox.find((m) => m.to[0] === 'new@example.com')!;
    const toOld = outbox.find((m) => m.to[0] === 'old@example.com')!;
    const code = toNew.text.match(/code: (\d{6})/)![1];
    const currentCode = toOld.text.match(/current address: (\d{6})/)![1];
    const wrong = (c: string) => (c === '000000' ? '111111' : '000000');
    expect((await pat.post('me/email/confirm', { code: wrong(code), currentCode })).body.error.code).toBe('wrong_code');
    expect((await pat.post('me/email/confirm', { code, currentCode: wrong(currentCode) })).body.error.code).toBe('wrong_code');
    expect(logins.get(id)!.email).toBe('old@example.com');
    expect((await pat.post('me/email/confirm', { code, currentCode })).body).toEqual({ email: 'new@example.com' });
    expect(logins.get(id)!.email).toBe('new@example.com');
    expect((await pat.get('me')).body.email).toBe('new@example.com');
    expect(outbox.at(-1)).toMatchObject({ to: ['old@example.com'], subject: 'Your BluGreen AI sign-in email was changed' });
    expect((await pat.post('me/email/confirm', { code, currentCode })).body.error.code).toBe('code_expired');
  });

  it('a token alone cannot change the email: the code from the new address is not enough (SEC-02)', async () => {
    const id = (await dir.create({ email: 'victim@example.com', displayName: 'Vic', password: 'x' })).id;
    const thief = await as(id, 'victim@example.com', 'Vic');
    await thief.get('me');
    outbox.length = 0;
    await thief.post('me/email/start', { email: 'thief@example.com' });
    const code = outbox.find((m) => m.to[0] === 'thief@example.com')!.text.match(/code: (\d{6})/)![1];
    expect((await thief.post('me/email/confirm', { code })).status).toBe(400); // currentCode is required
    for (let i = 0; i < 5; i++) await thief.post('me/email/confirm', { code, currentCode: String(i).padStart(6, '0') });
    expect((await thief.post('me/email/confirm', { code, currentCode: '999999' })).body.error.code).toBe('too_many_attempts');
    expect(logins.get(id)!.email).toBe('victim@example.com');
  });

  it('refuses an email someone else uses', async () => {
    const a = await as('oid-a', 'a@example.com');
    await a.get('me');
    const b = await as('oid-b', 'b@example.com');
    await b.get('me');
    expect((await b.post('me/email/start', { email: 'a@example.com' })).status).toBe(409);
  });
});

describe('deleting an account (A5)', () => {
  it('a student: the login goes, sign-in stops, and their notes and lessons are erased', async () => {
    const id = (await dir.create({ email: 'gone@example.com', displayName: 'Gone', password: 'x' })).id;
    const s = await as(id, 'gone@example.com', 'Gone');
    const userId = (await s.get('me')).body.id;
    await s.post('me/notes', { body: 'my secret swing thought' });
    expect((await s.call('DELETE', 'me/account', {})).status).toBe(400); // needs the confirmation
    expect((await s.call('DELETE', 'me/account', { confirm: true })).body).toEqual({ deleted: true });
    expect(logins.has(id)).toBe(false);
    const left = await (await db()).query('select count(*)::int n from golf_notes where student_id = $1', [userId]);
    expect(left.rows[0].n).toBe(0);
  });

  it('an instructor: each student keeps their lessons and notes, labeled former instructor', async () => {
    await seed({ reset: true });
    const michael = await as('oid-michael', 'test+michael@example.com');
    await michael.get('me');
    const sarah = await as('oid-sarah', 'test+sarah@example.com');
    const before = (await sarah.get('me/lessons')).body.length;
    expect((await michael.call('DELETE', 'me/account', { confirm: true })).body).toEqual({ deleted: true });

    const lessons = (await sarah.get('me/lessons')).body;
    expect(lessons).toHaveLength(before);
    expect(lessons[0].instructor).toMatchObject({ id: null, displayName: 'Michael Kathie', former: true });
    expect(lessons.find((l: { lessonType: { title: string } | null }) => l.lessonType?.title === 'Full swing fundamentals')).toBeTruthy();
    const notes = (await sarah.get('me/notes')).body;
    expect(notes.find((n: { body: string }) => /alignment stick/.test(n.body)).author).toMatchObject({ displayName: 'Michael Kathie', former: true });
    expect((await sarah.get('me/instructor')).body).toBeNull();
  });

  it('a configured admin cannot delete themselves', async () => {
    const admin = await as('oid-admin');
    expect((await admin.call('DELETE', 'me/account', { confirm: true })).status).toBe(403);
  });
});

describe('Disclaimer and terms (LGL-01)', () => {
  it('a new account has not accepted; accepting the current version is recorded with the time', async () => {
    const t = await as('oid-terms', 'terms@example.com', 'Terry');
    const me = (await t.get('me')).body;
    expect(me.terms).toMatchObject({ current: '2026-12-draft-2-local', accepted: null, acceptedAt: null });
    expect((await t.post('me/terms', { version: 'old-version' })).body.error.code).toBe('terms_changed');
    const r = await t.post('me/terms', { version: me.terms.current });
    expect(r.body.version).toBe('2026-12-draft-2-local');
    const after = (await t.get('me')).body.terms;
    expect(after.accepted).toBe('2026-12-draft-2-local');
    expect(new Date(after.acceptedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });
});
