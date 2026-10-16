// Applies pending migrations. Uses DATABASE_URL, or POSTGRES_HOST/POSTGRES_USER with your
// Microsoft Entra sign-in (az login) when you are a PostgreSQL Entra administrator.
import { closeDb, db } from '../src/lib/db.js';
import { migrate } from '../src/lib/migrate.js';

// db() reads this when first called, so the run below logs what it applies.
process.env.DB_AUTO_MIGRATE = 'false';
const pool = await db();
const applied = await migrate(pool, (m) => console.log(m));
console.log(applied.length ? `${applied.length} migration(s) applied` : 'Already up to date');
await closeDb();
