import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { FileReply, id, route } from '../lib/http.js';
import {
  confirmAge,
  confirmEmailChange,
  deleteOwnAccount,
  getPhoto,
  removePhoto,
  setPhoto,
  startEmailChange,
} from '../lib/my-account.js';
import { acceptTerms } from '../lib/terms.js';

// The person's own account: age check, photo, sign-in email, deleting the account.

// A2: a new account gives its date of birth before using BluGreen; under 18 is refused.
route('me-age', 'me/age', {
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const { birthday } = await ctx.body(z.object({ birthday: z.string().max(10) }));
      const r = await confirmAge(ctx.user.id, birthday);
      if (!r.accepted) throw new HttpError(403, 'account_blocked', 'BluGreen AI is for adults 18 and over.');
      return r;
    },
  },
});

// LGL-01: accept the Disclaimer and terms (the version the person was shown).
route('me-terms', 'me/terms', {
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const { version } = await ctx.body(z.object({ version: z.string().max(40) }));
      return acceptTerms(ctx.user.id, version);
    },
  },
});

// P1: the body is the image itself (JPEG, PNG or WebP, up to 2 MB).
route('me-photo', 'me/photo', {
  PUT: {
    access: 'user',
    handler: async (ctx) => {
      const type = (ctx.req.headers.get('content-type') ?? '').split(';')[0].trim();
      return setPhoto(ctx.user.id, Buffer.from(await ctx.req.arrayBuffer()), type);
    },
  },
  DELETE: {
    access: 'user',
    handler: async ({ user }) => removePhoto(user.id),
  },
});

route('person-photo', 'people/{id}/photo', {
  GET: {
    access: 'user',
    handler: async (ctx) => {
      const p = await getPhoto(ctx.user, id(ctx));
      return new FileReply(p.data, p.contentType);
    },
  },
});

// P2: change the sign-in email. The web app asks for the password again first; codes then go to
// the new address and to the current one (SEC-02), and the old address is told once it changes.
route('me-email-start', 'me/email/start', {
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const { email } = await ctx.body(z.object({ email: z.email().max(254) }));
      return startEmailChange(ctx.user, email);
    },
  },
});

route('me-email-confirm', 'me/email/confirm', {
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const { code, currentCode } = await ctx.body(z.object({ code: z.string().max(20), currentCode: z.string().max(20) }));
      return confirmEmailChange(ctx.user, code, currentCode);
    },
  },
});

// A5: delete my account, after one confirmation in the app ({ "confirm": true }).
route('me-delete', 'me/account', {
  DELETE: {
    access: 'user',
    handler: async (ctx) => {
      await ctx.body(z.object({ confirm: z.literal(true) }));
      return deleteOwnAccount(ctx.user);
    },
  },
});
