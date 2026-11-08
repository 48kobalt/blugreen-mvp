import { config } from './config.js';
import { db } from './db.js';
import { directory, generatePassword } from './directory.js';
import { HttpError, notFound } from './errors.js';
import { SAMPLE_PEOPLE, seedEmail } from './seed.js';
import { secrets } from './secrets.js';

// Dev only: sign-in logins for the sample people (Michael, Sarah, Jon), so the admin can sign in
// as any of them during QA. The API creates each login in the External ID tenant with an email
// identity (so people sign in with the sample email, not a tenant user name), keeps the password
// in Key Vault, and shows it on the admin screen. None of this exists outside Dev.

interface Stored {
  objectId: string;
  email: string;
  password: string;
}

const secretName = (key: string) => `test-login-${key}`;

function devOnly(): void {
  if (!config().allowsSeed) throw new HttpError(403, 'dev_only', 'Test logins exist only in Dev');
}

async function stored(key: string): Promise<Stored | null> {
  const raw = await secrets().get(secretName(key));
  return raw ? (JSON.parse(raw) as Stored) : null;
}

/** The sample people's login object ids, for the seed to attach their accounts to. */
export async function testLoginIds(): Promise<Record<string, string>> {
  if (!config().allowsSeed) return {};
  const ids: Record<string, string> = {};
  for (const p of SAMPLE_PEOPLE) {
    const s = await stored(p.key).catch(() => null);
    if (s) ids[p.key] = s.objectId;
  }
  return ids;
}

/** Points the sample account at its login, unless another account already uses that login. */
async function link(key: string, email: string, objectId: string): Promise<void> {
  await (await db()).query(
    `update users set external_id = $3
      where is_seed and (external_id = 'seed:' || $1 or lower(email) = lower($2))
        and not exists (select 1 from users where external_id = $3)`,
    [key, email, objectId],
  );
}

export async function listTestLogins() {
  devOnly();
  const pool = await db();
  const out = [];
  for (const p of SAMPLE_PEOPLE) {
    const email = seedEmail(p.key);
    const login = await stored(p.key);
    const account = (
      await pool.query<{ id: string; display_name: string; external_id: string; key_issued: boolean }>(
        `select u.id, u.display_name, u.external_id,
                exists (select 1 from instructor_keys k where k.user_id = u.id and k.revoked_at is null) as key_issued
           from users u
          where (u.is_seed and (u.external_id = 'seed:' || $1 or lower(u.email) = lower($2)))
             or ($3::text is not null and u.external_id = $3)
          order by u.is_seed desc limit 1`,
        [p.key, email, login?.objectId ?? null],
      )
    ).rows[0];
    out.push({
      key: p.key,
      name: p.name,
      role: p.role,
      email,
      login: login ? { email: login.email, password: login.password } : null,
      account: account
        ? {
            id: account.id,
            displayName: account.display_name,
            linked: !!login && account.external_id === login.objectId,
            instructorKeyIssued: account.key_issued,
          }
        : null,
    });
  }
  return out;
}

/** Creates any missing logins (or adopts one that already has the sample email) and links them. */
export async function provisionTestLogins() {
  devOnly();
  const dir = directory();
  for (const p of SAMPLE_PEOPLE) {
    const email = seedEmail(p.key);
    let s = await stored(p.key);
    const existing = await dir.findByEmail(email);
    if (!s || !existing || existing.id !== s.objectId) {
      const password = generatePassword();
      let objectId: string;
      if (existing) {
        await dir.setPassword(existing.id, password);
        objectId = existing.id;
      } else {
        objectId = (await dir.create({ email, displayName: p.name, password })).id;
      }
      s = { objectId, email, password };
      await secrets().set(secretName(p.key), JSON.stringify(s));
    }
    await link(p.key, email, s.objectId);
  }
  return listTestLogins();
}

/** A new password for one sample person's login. */
export async function resetTestPassword(key: string) {
  devOnly();
  if (!SAMPLE_PEOPLE.some((p) => p.key === key)) throw notFound('No such sample person');
  const s = await stored(key);
  if (!s) throw notFound('That login does not exist yet. Create the test logins first.');
  const password = generatePassword();
  await directory().setPassword(s.objectId, password);
  await secrets().set(secretName(key), JSON.stringify({ ...s, password }));
  return listTestLogins();
}
