// Loads the Dev sample data (or with --reset, deletes and reloads it). Refuses outside Dev and
// local. Prints the seed instructors' keys.
import { closeDb } from '../src/lib/db.js';
import { seed } from '../src/lib/seed.js';

const result = await seed({ reset: process.argv.includes('--reset') });
if (result.removedAccounts) console.log(`Removed ${result.removedAccounts} sample account(s)`);
if (!result.created) console.log('Sample data is already loaded (use --reset to reload it)');
for (const a of result.accounts) {
  console.log(`${a.role.padEnd(10)} ${a.name.padEnd(14)} ${a.email}${a.instructorKey ? `  key ${a.instructorKey}` : ''}`);
}
await closeDb();
