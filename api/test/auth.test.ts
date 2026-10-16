import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb } from '../src/lib/db.js';
import { invoke } from '../src/lib/http.js';
import { as, resetDatabase, token } from './helpers.js';

beforeAll(resetDatabase);
afterAll(closeDb);

describe('sign-in', () => {
  it('health is public and migrates the database', async () => {
    const r = await invoke('GET', 'health');
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('ok');
  });

  it('rejects a missing token', async () => {
    const r = await invoke('GET', 'me');
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('unauthenticated');
  });

  it('rejects a token for another audience, issuer, or that has expired', async () => {
    for (const t of [
      await token('x', {}, { audience: 'api://someone-else' }),
      await token('x', {}, { issuer: 'https://evil.example/v2.0' }),
      await token('x', {}, { expiresIn: '-5m' }),
    ]) {
      const r = await invoke('GET', 'me', { headers: { authorization: `Bearer ${t}` } });
      expect(r.status).toBe(401);
    }
  });

  it('creates the account on first sign-in as a student', async () => {
    const me = await as('oid-1', 'Pat@Example.com', 'Pat Smith');
    const r = await me.get('me');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ email: 'pat@example.com', displayName: 'Pat Smith', roles: ['student'] });
    const again = await me.get('me');
    expect(again.body.id).toBe(r.body.id);
    expect((await me.get('me/student-profile')).body).toMatchObject({ handicap: null });
  });

  it('makes ADMIN_EXTERNAL_IDS admins', async () => {
    const admin = await as('oid-admin', 'ken@example.com', 'Ken');
    expect((await admin.get('me')).body.roles).toEqual(['admin', 'student']);
    const student = await as('oid-1');
    expect((await student.get('manage/users')).status).toBe(403);
    expect((await admin.get('manage/users')).status).toBe(200);
  });

  it('validates input', async () => {
    const me = await as('oid-1');
    const r = await me.put('me/student-profile', { handicap: 99 });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('invalid_request');
    expect((await me.get('me/lessons/not-a-uuid')).status).toBe(404);
  });
});
