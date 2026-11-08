import { z } from 'zod';
import { codeIsOpen } from '../lib/access-codes.js';
import { config } from '../lib/config.js';
import { route } from '../lib/http.js';

// Before sign-up: the landing page checks the invite code, so no one creates a sign-in login
// only to be turned away. The code is used for real when the new account is created.
route('access-code-check', 'access-codes/check', {
  POST: {
    access: 'public',
    handler: async (ctx) => {
      const { code } = await ctx.body(z.object({ code: z.string().max(40) }));
      if (!config().requireAccessCode) return { required: false, valid: true };
      return { required: true, valid: await codeIsOpen(code) };
    },
  },
});
