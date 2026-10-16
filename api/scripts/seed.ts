// Loads the Dev sample data (or with --reset, deletes and reloads it). Refuses outside Dev and
// local. Prints the instructor keys it issues.
import { closeDb } from '../src/lib/db.js';
import { seed } from '../src/lib/seed.js';

const result = await seed({ reset: process.argv.includes('--reset') });
if (result.removedAccounts) console.log(`Removed ${result.removedAccounts} sample account(s)`);
if (!result.created) console.log('Sample data is already loaded (use --reset to reload it)');
for (const a of result.accounts) {
  console.log(`${a.role.padEnd(10)} ${a.name.padEnd(14)} ${a.email}${a.instructorKey ? `  key ${a.instructorKey}` : ''}`);
}
if (result.created && !result.superUser) console.log('No ADMIN_EXTERNAL_IDS set, so no super user sample data');
if (result.superUser) {
  const key = result.superUser.instructorKey;
  console.log(`super user ${result.superUser.name}${key ? `  key ${key}` : '  (keeps its existing instructor key)'}`);
}
await closeDb();
