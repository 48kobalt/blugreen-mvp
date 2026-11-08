import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeDb } from '../src/lib/db.js';
import { setMailerForTests, type Email } from '../src/lib/email.js';
import { as, resetDatabase } from './helpers.js';

const outbox: Email[] = [];
let mailWorks = true;

beforeAll(async () => {
  await resetDatabase();
  setMailerForTests(async (e) => {
    if (!mailWorks) throw new Error('mail is down');
    outbox.push(e);
    return true;
  });
});
afterAll(async () => {
  setMailerForTests(undefined);
  delete process.env.ADMIN_NOTIFY_EMAIL;
  await closeDb();
});
beforeEach(() => {
  outbox.length = 0;
  mailWorks = true;
});

type Client = Awaited<ReturnType<typeof as>>;

describe('instructor applications', () => {
  let admin: Client;
  let pat: Client;

  beforeAll(async () => {
    admin = await as('oid-admin', 'ken@blugreen.example', 'Ken');
    await admin.get('me');
    pat = await as('oid-pat', 'pat@example.com', 'Pat Pro');
    await pat.get('me');
  });

  it('emails the admin inbox from ADMIN_NOTIFY_EMAIL', async () => {
    process.env.ADMIN_NOTIFY_EMAIL = 'approvals@blugreen.example';
    process.env.APP_BASE_URL = 'https://app.example/';
    const r = await pat.post('me/instructor-application', { message: 'PGA member, teach at Lions' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'pending', adminNotified: true });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toEqual(['approvals@blugreen.example']);
    expect(outbox[0].subject).toContain('Pat Pro');
    expect(outbox[0].text).toContain('PGA member, teach at Lions');
    expect(outbox[0].text).toContain('https://app.example/admin/instructor-applications');
    // One waiting application at a time.
    expect((await pat.post('me/instructor-application', {})).status).toBe(409);
  });

  it('only admins see and decide applications', async () => {
    expect((await pat.get('manage/instructor-applications')).status).toBe(403);
    const list = (await admin.get('manage/instructor-applications')).body;
    expect(list).toHaveLength(1);
    expect(list[0].applicant).toMatchObject({ displayName: 'Pat Pro', email: 'pat@example.com' });
  });

  it('approval emails the key to the applicant and shows it to the admin once', async () => {
    const appId = (await admin.get('manage/instructor-applications')).body[0].id;
    const r = await admin.post(`manage/instructor-applications/${appId}/approve`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ keyEmailed: true, application: { status: 'approved' } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toEqual(['pat@example.com']);
    const key = outbox[0].text.match(/key: (\d{6})/)![1];
    expect(r.body.instructorKey).toBe(key);

    expect((await pat.get('me')).body.roles).toEqual(['instructor', 'student']);
    expect((await pat.post('portal/instructor', { key })).status).toBe(200);
    expect((await admin.post(`manage/instructor-applications/${appId}/approve`)).status).toBe(409);
    expect((await pat.post('me/instructor-application', {})).status).toBe(409);
  });

  it('a reset key reaches the admin whether or not the email is sent', async () => {
    const patId = (await pat.get('me')).body.id;
    mailWorks = false;
    const r = await admin.post(`manage/users/${patId}/instructor-key`);
    expect(r.body).toMatchObject({ keyEmailed: false });
    expect(r.body.instructorKey).toMatch(/^\d{6}$/);
    mailWorks = true;
    const again = await admin.post(`manage/users/${patId}/instructor-key`);
    expect(again.body).toMatchObject({ keyEmailed: true });
    expect(again.body.instructorKey).toMatch(/^\d{6}$/);
    expect(again.body.instructorKey).not.toBe(r.body.instructorKey);
  });

  it('an instructor can ask Site Admin for a new key', async () => {
    outbox.length = 0;
    const r = await pat.post('me/instructor-key/request');
    expect(r.body).toEqual({ requested: true });
    // A second press within 10 minutes does not send again.
    await pat.post('me/instructor-key/request');
    expect(outbox.filter((m) => m.subject.includes('new instructor key'))).toHaveLength(1);
    const inbox = (await admin.get('manage/conversations')).body;
    expect(inbox[0].lastMessage.body).toMatch(/new instructor key/);
  });

  it('falls back to admin accounts when no inbox is set, and handles decline and withdraw', async () => {
    delete process.env.ADMIN_NOTIFY_EMAIL;
    const sam = await as('oid-sam', 'sam@example.com', 'Sam');
    await sam.get('me');
    expect((await sam.post('me/instructor-application')).status).toBe(201);
    expect(outbox[0].to).toEqual(['ken@blugreen.example']);
    expect((await sam.del('me/instructor-application')).status).toBe(204);
    expect((await sam.get('me/instructor-application')).body.status).toBe('withdrawn');

    const appId = (await sam.post('me/instructor-application', { message: 'second try' })).body.id;
    outbox.length = 0;
    const r = await admin.post(`manage/instructor-applications/${appId}/reject`, { note: 'Add your certification' });
    expect(r.body).toMatchObject({ status: 'rejected', decisionNote: 'Add your certification' });
    expect(outbox[0].to).toEqual(['sam@example.com']);
    expect((await sam.get('me')).body.roles).toEqual(['student']);
  });

  it('a failed admin email still saves the application', async () => {
    mailWorks = false;
    const lee = await as('oid-lee', 'lee@example.com', 'Lee');
    await lee.get('me');
    const r = await lee.post('me/instructor-application', {});
    expect(r.status).toBe(201);
    expect(r.body.adminNotified).toBe(false);
  });
});
