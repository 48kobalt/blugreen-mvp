import pg from 'pg';
import { DefaultAzureCredential } from '@azure/identity';
import { config } from './config.js';
import { migrate } from './migrate.js';

// Azure Database for PostgreSQL accepts a Microsoft Entra access token as the password.
const POSTGRES_SCOPE = 'https://ossrdbms-aad.database.windows.net/.default';

let pool: pg.Pool | undefined;
let ready: Promise<void> | undefined;
let credential: DefaultAzureCredential | undefined;
let cachedToken: { token: string; expiresOn: number } | undefined;

async function entraPassword(): Promise<string> {
  // Reuse the token until five minutes before it expires.
  if (cachedToken && cachedToken.expiresOn - Date.now() > 5 * 60_000) return cachedToken.token;
  // In Azure, AZURE_CLIENT_ID selects the API's user-assigned identity.
  credential ??= new DefaultAzureCredential({ managedIdentityClientId: process.env.AZURE_CLIENT_ID });
  const t = await credential.getToken(POSTGRES_SCOPE);
  if (!t) throw new Error('Could not get a Microsoft Entra token for PostgreSQL');
  cachedToken = { token: t.token, expiresOn: t.expiresOnTimestamp };
  return t.token;
}

function createPool(): pg.Pool {
  const c = config().database;
  if (c.url) return new pg.Pool({ connectionString: c.url, max: 5 });
  if (!c.host || !c.user) throw new Error('Set DATABASE_URL, or POSTGRES_HOST and POSTGRES_USER');
  return new pg.Pool({
    host: c.host,
    database: c.database,
    user: c.user,
    password: entraPassword,
    port: 5432,
    ssl: { rejectUnauthorized: true },
    // Burstable B1ms allows about 50 connections; keep each Functions instance small.
    max: 5,
    idleTimeoutMillis: 30_000,
  });
}

/** The shared pool, with migrations applied the first time it is used. */
export async function db(): Promise<pg.Pool> {
  pool ??= createPool();
  if (config().database.autoMigrate) {
    ready ??= migrate(pool).then(
      () => {},
      (err) => {
        ready = undefined;
        throw err;
      },
    );
    await ready;
  }
  return pool;
}

export type Queryable = pg.Pool | pg.PoolClient;

/** Runs fn in one transaction on one connection. */
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await (await db()).connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** For tests and scripts. */
export async function closeDb(): Promise<void> {
  const p = pool;
  pool = undefined;
  ready = undefined;
  await p?.end();
}
