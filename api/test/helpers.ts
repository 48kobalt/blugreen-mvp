import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet } from 'jose';
import pg from 'pg';
import { setVerifierForTests } from '../src/lib/auth.js';
import { closeDb } from '../src/lib/db.js';
import { invoke } from '../src/lib/http.js';

// Registers every route.
import '../src/functions/health.js';
import '../src/functions/me.js';
import '../src/functions/instructors.js';
import '../src/functions/student.js';
import '../src/functions/instructor.js';
import '../src/functions/manage.js';
import '../src/functions/messages.js';
import '../src/functions/access.js';
import '../src/functions/coach.js';
import '../src/functions/account.js';
import '../src/functions/people.js';
import '../src/functions/recordings.js';

export const ISSUER = 'https://test-tenant.ciamlogin.com/test-tenant/v2.0';
const keys = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'test', alg: 'RS256' };
setVerifierForTests({ issuer: ISSUER, keys: createLocalJWKSet({ keys: [jwk] }) });

export async function token(
  oid: string,
  claims: Record<string, unknown> = {},
  opts: { audience?: string; issuer?: string; expiresIn?: string } = {},
): Promise<string> {
  return new SignJWT({ oid, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer(opts.issuer ?? ISSUER)
    .setAudience(opts.audience ?? 'api://blugreen-test')
    .setIssuedAt()
    .setExpirationTime(opts.expiresIn ?? '1h')
    .sign(keys.privateKey);
}

/** An API client for one signed-in person. */
export async function as(oid: string, email?: string, name?: string) {
  const bearer = await token(oid, { email, name });
  let portal: string | undefined;
  const call = (method: Parameters<typeof invoke>[0], path: string, body?: unknown, headers: Record<string, string> = {}) =>
    invoke(method, path, {
      body,
      headers: { authorization: `Bearer ${bearer}`, ...(portal ? { 'x-portal-session': portal } : {}), ...headers },
    });
  return {
    call,
    get: (p: string) => call('GET', p),
    post: (p: string, b?: unknown) => call('POST', p, b ?? {}),
    put: (p: string, b: unknown) => call('PUT', p, b),
    patch: (p: string, b: unknown) => call('PATCH', p, b),
    del: (p: string) => call('DELETE', p),
    setPortal(t: string | undefined) {
      portal = t;
    },
  };
}

/** Drops everything so each test file starts from an empty, freshly migrated database. */
export async function resetDatabase(): Promise<void> {
  await closeDb();
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query('drop schema public cascade; create schema public;');
  await c.end();
}
