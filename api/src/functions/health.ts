import { db } from '../lib/db.js';
import { config } from '../lib/config.js';
import { route } from '../lib/http.js';

route('health', 'health', {
  GET: {
    access: 'public',
    handler: async () => {
      await (await db()).query('select 1');
      return { status: 'ok', env: config().env };
    },
  },
});
