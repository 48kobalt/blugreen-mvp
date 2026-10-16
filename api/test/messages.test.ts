import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '../src/lib/db.js';
import { seed } from '../src/lib/seed.js';
import { as, resetDatabase } from './helpers.js';

beforeAll(async () => {
  await resetDatabase();
  await seed();
});
afterAll(closeDb);

const ken = () => as('oid-admin', 'ken@example.com', 'Ken');
const sarah = () => as('oid-sarah', 'test+sarah@example.com');
const jon = () => as('oid-jon', 'test+jon@example.com');
const michael = () => as('oid-michael', 'test+michael@example.com');

describe('messages', () => {
  it('sample conversations show up for each person', async () => {
    const s = await sarah();
    const convs = (await s.get('me/conversations')).body;
    expect(convs.map((c: { with: { displayName: string } }) => c.with.displayName).sort()).toEqual([
      'Michael Kathie',
      'Site Admin',
    ]);
    const admin = convs.find((c: { with: { id: string } }) => c.with.id === 'site-admin');
    expect(admin.unread).toBe(1);
    const m = (await michael().then((c) => c.get('me/conversations'))).body;
    const fromJon = m.find((c: { with: { displayName: string } }) => c.with.displayName === 'Jon Augusta');
    expect(fromJon.unread).toBe(1);
  });

  it('admin messages show as Site Admin, never as Ken', async () => {
    const k = await ken();
    const j = await jon();
    const jonId = (await j.get('me')).body.id;
    expect((await k.post('manage/messages', { to: [jonId], body: 'Course is closed Monday.' })).status).toBe(201);
    const thread = (await j.get('me/messages?with=site-admin')).body;
    const last = thread[thread.length - 1];
    expect(last).toMatchObject({ body: 'Course is closed Monday.', mine: false, from: { id: 'site-admin', displayName: 'Site Admin' } });
    expect(JSON.stringify(thread)).not.toContain('Ken');
    // Ken's own conversations do not include what he sent as Site Admin.
    const mine = (await k.get('me/conversations')).body;
    expect(mine.some((c: { with: { displayName: string } }) => c.with.displayName === 'Jon Augusta')).toBe(false);
  });

  it('replies to Site Admin reach the admin inbox', async () => {
    const j = await jon();
    const jonId = (await j.get('me')).body.id;
    expect((await j.post('me/messages', { to: 'site-admin', body: 'Thanks!' })).status).toBe(201);
    const k = await ken();
    const inbox = (await k.get('manage/conversations')).body;
    const withJon = inbox.find((c: { with: { id: string } }) => c.with.id === jonId);
    expect(withJon).toMatchObject({ with: { displayName: 'Jon Augusta' }, unread: 1, lastMessage: { body: 'Thanks!' } });
    const thread = (await k.get(`manage/messages?with=${jonId}`)).body;
    expect(thread.map((m: { mine: boolean }) => m.mine)).toEqual([true, true, false]);
    expect((await k.post('manage/messages/read', { with: jonId })).body).toEqual({ updated: 1 });
  });

  it('students message their instructor and back, and read state is per person', async () => {
    const s = await sarah();
    const m = await michael();
    const michaelId = (await m.get('me')).body.id;
    const sarahId = (await s.get('me')).body.id;
    expect((await s.post('me/messages', { to: michaelId, body: 'See you Thursday' })).body).toMatchObject({ mine: true });
    expect((await m.get('me/conversations')).body.find((c: { with: { id: string } }) => c.with.id === sarahId).unread).toBe(1);
    expect((await m.post('me/messages/read', { with: sarahId })).body).toEqual({ updated: 1 });
    expect((await s.get('me/contacts')).body.map((c: { relation: string }) => c.relation)).toEqual(['instructor', 'site-admin']);
  });

  it('students cannot message people they are not linked to', async () => {
    const s = await sarah();
    const jonId = (await (await jon()).get('me')).body.id;
    expect((await s.post('me/messages', { to: jonId, body: 'hi' })).status).toBe(404);
    expect((await s.post('manage/messages', { to: [jonId], body: 'hi' })).status).toBe(403);
    expect((await s.get('me/messages?with=nope')).status).toBe(400);
  });
});

describe('profile details', () => {
  it('birthday and phone are editable; under-18 birthdays are refused', async () => {
    const j = await jon();
    expect((await j.patch('me', { phone: '555-555-0150' })).body).toMatchObject({ phone: '555-555-0150', birthday: '1985-11-03' });
    expect((await j.patch('me', { birthday: '2020-01-01' })).status).toBe(400);
    expect((await j.patch('me', { birthday: '1985-02-30' })).status).toBe(400);
    expect((await j.patch('me', { birthday: null })).body.birthday).toBeNull();
  });
});
