import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type pg from 'pg';
import { config } from './config.js';
import { db, tx } from './db.js';
import { HttpError, notFound } from './errors.js';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1 };

export function generateKey(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export async function hashKey(key: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(key, salt, 32, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function keyMatches(key: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(key, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(actual, expected);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

async function logEvent(c: pg.PoolClient | pg.Pool, userId: string, action: string, actorId: string | null) {
  await c.query('insert into instructor_key_events (user_id, action, actor_id) values ($1, $2, $3)', [
    userId,
    action,
    actorId,
  ]);
}

export interface KeyStatus {
  issued: boolean;
  lockedUntil: string | null;
}

export async function keyStatus(userId: string): Promise<KeyStatus> {
  const r = await (await db()).query<{ locked_until: Date | null }>(
    `select case when locked_until > now() then locked_until end as locked_until
       from instructor_keys where user_id = $1 and revoked_at is null`,
    [userId],
  );
  const row = r.rows[0];
  return { issued: !!row, lockedUntil: row?.locked_until?.toISOString() ?? null };
}

/**
 * Admin: gives the account a new key (replacing any old one), clears any lockout, makes the
 * account an instructor and closes its open instructor sessions. Returns the key, shown once.
 */
export async function issueKey(userId: string, adminId: string | null, client?: pg.PoolClient): Promise<string> {
  const key = generateKey();
  const keyHash = await hashKey(key);
  const run = async (c: pg.PoolClient) => {
    const exists = await c.query('select 1 from users where id = $1', [userId]);
    if (!exists.rowCount) throw notFound('No such user');
    await c.query(
      `insert into instructor_keys (user_id, key_hash, issued_by) values ($1, $2, $3)
       on conflict (user_id) do update
         set key_hash = excluded.key_hash, issued_by = excluded.issued_by, issued_at = now(),
             failed_attempts = 0, locked_until = null, revoked_at = null`,
      [userId, keyHash, adminId],
    );
    await c.query(`insert into user_roles (user_id, role) values ($1, 'instructor') on conflict do nothing`, [userId]);
    await c.query('insert into instructor_profiles (user_id) values ($1) on conflict do nothing', [userId]);
    await c.query('delete from portal_sessions where user_id = $1', [userId]);
    await logEvent(c, userId, 'issued', adminId);
  };
  if (client) await run(client);
  else await tx(run);
  return key;
}

/** Admin: the account can no longer open the instructor portal. Its instructor data stays. */
export async function revokeKey(userId: string, adminId: string): Promise<void> {
  await tx(async (c) => {
    const r = await c.query('update instructor_keys set revoked_at = now() where user_id = $1 and revoked_at is null', [
      userId,
    ]);
    if (!r.rowCount) throw notFound('This user has no active instructor key');
    await c.query(`delete from user_roles where user_id = $1 and role = 'instructor'`, [userId]);
    await c.query('delete from portal_sessions where user_id = $1', [userId]);
    await logEvent(c, userId, 'revoked', adminId);
  });
}

/** Admin: clears a lockout without changing the key. */
export async function unlockKey(userId: string, adminId: string): Promise<void> {
  const pool = await db();
  const r = await pool.query(
    'update instructor_keys set failed_attempts = 0, locked_until = null where user_id = $1 and revoked_at is null',
    [userId],
  );
  if (!r.rowCount) throw notFound('This user has no active instructor key');
  await logEvent(pool, userId, 'unlocked', adminId);
}

export interface PortalSession {
  token: string;
  expiresAt: string;
}

/**
 * Student to instructor: checks the key and, if it matches, opens an instructor session.
 * After maxAttempts wrong keys in a row the key locks for lockMinutes.
 */
export async function openInstructorPortal(userId: string, key: string): Promise<PortalSession> {
  const { maxAttempts, lockMinutes } = config().instructorKey;
  const hours = config().portalSessionHours;

  // The row lock serializes guesses, so parallel requests cannot exceed the attempt limit.
  const outcome = await tx(async (c) => {
    const r = await c.query<{ key_hash: string; failed_attempts: number; locked_until: Date | null }>(
      'select key_hash, failed_attempts, locked_until from instructor_keys where user_id = $1 and revoked_at is null for update',
      [userId],
    );
    const row = r.rows[0];
    if (!row) return { kind: 'no_key' as const };
    if (row.locked_until && row.locked_until > new Date()) return { kind: 'locked' as const, until: row.locked_until };

    // An expired lock starts a fresh count.
    const priorFailures = row.locked_until ? 0 : row.failed_attempts;

    if (/^\d{6}$/.test(key) && (await keyMatches(key, row.key_hash))) {
      await c.query('update instructor_keys set failed_attempts = 0, locked_until = null where user_id = $1', [userId]);
      const token = randomBytes(32).toString('base64url');
      const s = await c.query<{ expires_at: Date }>(
        `insert into portal_sessions (user_id, token_hash, expires_at)
         values ($1, $2, now() + make_interval(hours => $3)) returning expires_at`,
        [userId, sha256(token), hours],
      );
      // Tidy up this account's expired sessions while here.
      await c.query('delete from portal_sessions where user_id = $1 and expires_at < now()', [userId]);
      await logEvent(c, userId, 'verified', null);
      return { kind: 'ok' as const, session: { token, expiresAt: s.rows[0].expires_at.toISOString() } };
    }

    const failures = priorFailures + 1;
    if (failures >= maxAttempts) {
      const l = await c.query<{ locked_until: Date }>(
        `update instructor_keys set failed_attempts = 0, locked_until = now() + make_interval(mins => $2)
          where user_id = $1 returning locked_until`,
        [userId, lockMinutes],
      );
      await logEvent(c, userId, 'locked', null);
      return { kind: 'locked' as const, until: l.rows[0].locked_until };
    }
    await c.query('update instructor_keys set failed_attempts = $2, locked_until = null where user_id = $1', [
      userId,
      failures,
    ]);
    await logEvent(c, userId, 'failed', null);
    return { kind: 'wrong' as const, remaining: maxAttempts - failures };
  });

  switch (outcome.kind) {
    case 'ok':
      return outcome.session;
    case 'no_key':
      throw new HttpError(403, 'no_instructor_key', 'This account has no instructor key. Ask the admin for one.');
    case 'locked':
      throw new HttpError(423, 'instructor_key_locked', 'Too many wrong keys. Try again later or ask the admin.', {
        lockedUntil: outcome.until.toISOString(),
      });
    case 'wrong':
      throw new HttpError(403, 'wrong_instructor_key', 'That key is not right.', {
        attemptsRemaining: outcome.remaining,
      });
  }
}

/** Instructor to student: closes the account's instructor sessions. */
export async function closeInstructorPortal(userId: string): Promise<void> {
  await (await db()).query('delete from portal_sessions where user_id = $1', [userId]);
}

/** True when the token is an unexpired instructor session for this account with a live key. */
export async function portalSessionValid(userId: string, token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const r = await (await db()).query(
    `select 1 from portal_sessions s
       join instructor_keys k on k.user_id = s.user_id and k.revoked_at is null
      where s.user_id = $1 and s.token_hash = $2 and s.expires_at > now()`,
    [userId, sha256(token)],
  );
  return !!r.rowCount;
}
