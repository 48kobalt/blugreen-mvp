import { randomInt } from 'node:crypto';
import type pg from 'pg';
import { db } from './db.js';
import { HttpError, notFound } from './errors.js';

// Invite codes: the admin makes one per person; it opens one sign-up. Shown as XXXX-XXXX.

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O or 1/I
const SHAPE = /^[2-9A-HJ-NP-Z]{8}$/;

/** Uppercase with spaces and dashes dropped, so "k7mq-2xpa " matches "K7MQ2XPA". */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const formatCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

function generate(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

const CODE = `
  select c.id, c.code, c.label, c.created_at as "createdAt", c.expires_at as "expiresAt",
         c.revoked_at as "revokedAt", c.used_at as "usedAt",
         case when u.id is null then null else json_build_object('id', u.id, 'displayName', u.display_name, 'email', u.email) end as "usedBy",
         case when c.used_at is not null then 'used'
              when c.revoked_at is not null then 'revoked'
              when c.expires_at is not null and c.expires_at <= now() then 'expired'
              else 'open' end as status
    from access_codes c
    left join users u on u.id = c.used_by`;

type CodeRow = { code: string } & Record<string, unknown>;
const shape = (r: CodeRow) => ({ ...r, code: formatCode(r.code) });

export async function createCode(label: string, adminId: string, expiresInDays?: number) {
  const pool = await db();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await pool.query<{ id: string }>(
        `insert into access_codes (code, label, created_by, expires_at)
         values ($1, $2, $3, case when $4::int is null then null else now() + make_interval(days => $4) end)
         returning id`,
        [generate(), label, adminId, expiresInDays ?? null],
      );
      return shape((await pool.query<CodeRow>(`${CODE} where c.id = $1`, [r.rows[0].id])).rows[0]);
    } catch (err) {
      if ((err as { code?: string }).code !== '23505') throw err;
    }
  }
  throw new Error('Could not make a unique code');
}

export async function listCodes() {
  const r = await (await db()).query<CodeRow>(`${CODE} order by c.created_at desc limit 500`);
  return r.rows.map(shape);
}

export async function revokeCode(id: string): Promise<void> {
  const pool = await db();
  const r = await pool.query('update access_codes set revoked_at = now() where id = $1 and used_at is null and revoked_at is null', [id]);
  if (!r.rowCount) {
    const exists = await pool.query('select 1 from access_codes where id = $1', [id]);
    if (!exists.rowCount) throw notFound('No such code');
    throw new HttpError(409, 'conflict', 'That code is already used or revoked');
  }
}

/** Whether a code would open a sign-up right now. */
export async function codeIsOpen(input: string): Promise<boolean> {
  const code = normalizeCode(input);
  if (!SHAPE.test(code)) return false;
  const r = await (await db()).query(
    `select 1 from access_codes
      where code = $1 and used_at is null and revoked_at is null and (expires_at is null or expires_at > now())`,
    [code],
  );
  return !!r.rowCount;
}

/** Uses the code for a new account, inside the transaction that creates it. Returns its id. */
export async function redeemCode(c: pg.PoolClient, input: string | undefined, userId: string): Promise<string> {
  const code = input ? normalizeCode(input) : '';
  if (!code) {
    throw new HttpError(403, 'access_code_required', 'BluGreen is invitation-only for now. Enter the invite code you were given.');
  }
  const r = await c.query<{ id: string }>(
    `update access_codes set used_by = $2, used_at = now()
      where code = $1 and used_at is null and revoked_at is null and (expires_at is null or expires_at > now())
      returning id`,
    [code, userId],
  );
  if (!r.rowCount) {
    throw new HttpError(403, 'access_code_invalid', 'That invite code is not valid or was already used. Check it, or ask for a new one.');
  }
  return r.rows[0].id;
}
