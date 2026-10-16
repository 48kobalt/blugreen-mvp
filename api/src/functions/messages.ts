import { z } from 'zod';
import { created, route } from '../lib/http.js';
import {
  contacts,
  conversations,
  markRead,
  parsePartner,
  send,
  sendAsSiteAdmin,
  SITE_ADMIN,
  thread,
} from '../lib/messages.js';

// Messaging. Personal messages work in either portal; Site Admin messages are under manage/.

const body = z.string().trim().min(1).max(4000);
const withPartner = z.object({ with: z.string() });

route('me-contacts', 'me/contacts', {
  GET: {
    access: 'user',
    handler: async ({ user }) => contacts(user.id),
  },
});

route('me-conversations', 'me/conversations', {
  GET: {
    access: 'user',
    handler: async ({ user }) => conversations(user.id),
  },
});

route('me-messages', 'me/messages', {
  // ?with=<user id> or ?with=site-admin
  GET: {
    access: 'user',
    handler: async ({ user, query }) => thread(user.id, parsePartner(query.get('with'))),
  },
  // { to: <user id> | "site-admin", body }
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const b = await ctx.body(z.object({ to: z.union([z.uuid(), z.literal(SITE_ADMIN)]), body }));
      return created(await send(ctx.user.id, parsePartner(b.to), b.body));
    },
  },
});

route('me-messages-read', 'me/messages/read', {
  POST: {
    access: 'user',
    handler: async (ctx) => markRead(ctx.user.id, parsePartner((await ctx.body(withPartner)).with)),
  },
});

route('manage-conversations', 'manage/conversations', {
  GET: {
    access: 'admin',
    handler: async () => conversations(null),
  },
});

route('manage-messages', 'manage/messages', {
  // ?with=<user id>: the Site Admin conversation with that person.
  GET: {
    access: 'admin',
    handler: async ({ query }) => {
      const partner = parsePartner(query.get('with'));
      return partner === SITE_ADMIN ? [] : thread(null, partner);
    },
  },
  // { to: [<user id>, …], body }: sent as Site Admin, one message per person.
  POST: {
    access: 'admin',
    handler: async (ctx) => {
      const b = await ctx.body(z.object({ to: z.array(z.uuid()).min(1).max(500), body }));
      return created(await sendAsSiteAdmin(ctx.user.id, b.to, b.body));
    },
  },
});

route('manage-messages-read', 'manage/messages/read', {
  POST: {
    access: 'admin',
    handler: async (ctx) => markRead(null, parsePartner((await ctx.body(withPartner)).with)),
  },
});
