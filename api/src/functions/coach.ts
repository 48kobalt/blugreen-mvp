import { z } from 'zod';
import { ask, cancelAction, clearHistory, confirmAction, history } from '../lib/coach/index.js';
import { HttpError, notFound } from '../lib/errors.js';
import { FAQ } from '../lib/faq.js';
import { PORTAL_HEADER, route, type Ctx } from '../lib/http.js';
import { portalSessionValid } from '../lib/instructor-key.js';
import { getSettings } from '../lib/profile.js';

// The AI coach. Students ask about their own game; instructors (with their key, or admins) ask
// about their own students.

const portal = z.enum(['student', 'instructor']);

/** Whether the caller may use the instructor side right now: admin, or instructor with an open portal. */
async function instructorAllowed(ctx: Ctx): Promise<boolean> {
  if (ctx.user.roles.has('admin')) return true;
  if (!ctx.user.roles.has('instructor')) return false;
  return portalSessionValid(ctx.user.id, ctx.req.headers.get(PORTAL_HEADER) ?? undefined);
}

async function requirePortal(ctx: Ctx, p: 'student' | 'instructor'): Promise<void> {
  if (p === 'instructor' && !(await instructorAllowed(ctx))) {
    throw new HttpError(403, 'instructor_portal_locked', 'Enter your instructor key to open the instructor portal');
  }
}

route('coach-ask', 'coach/ask', {
  // { question, portal, general? }: general asks for general golf advice for a question the
  // notes did not cover (the golfer chose it).
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const b = await ctx.body(
        z.object({ question: z.string().trim().min(1).max(2000), portal: portal.default('student'), general: z.boolean().default(false) }),
      );
      await requirePortal(ctx, b.portal);
      const settings = await getSettings(ctx.user.id);
      return ask({
        userId: ctx.user.id,
        displayName: ctx.user.displayName,
        portal: b.portal,
        question: b.question,
        general: b.general && b.portal === 'student',
        timeZone: settings.timeZone ?? undefined,
      });
    },
  },
});

route('coach-history', 'coach/history', {
  // ?portal=student|instructor&limit=20: newest first.
  GET: {
    access: 'user',
    handler: async (ctx) => {
      const p = portal.parse(ctx.query.get('portal') ?? 'student');
      await requirePortal(ctx, p);
      return history(ctx.user.id, p, Number(ctx.query.get('limit') ?? 40));
    },
  },
  // Clears this portal's conversation.
  DELETE: {
    access: 'user',
    handler: async (ctx) => {
      const p = portal.parse(ctx.query.get('portal') ?? 'student');
      await clearHistory(ctx.user.id, p);
    },
  },
});

route('coach-action-confirm', 'coach/actions/{id}/confirm', {
  POST: {
    access: 'user',
    handler: async (ctx) => confirmAction(ctx.user.id, actionId(ctx), () => instructorAllowed(ctx)),
  },
});

route('coach-action-cancel', 'coach/actions/{id}/cancel', {
  POST: {
    access: 'user',
    handler: async (ctx) => cancelAction(ctx.user.id, actionId(ctx)),
  },
});

function actionId(ctx: Ctx): string {
  const v = ctx.params.id;
  if (!v || !/^[0-9a-f-]{36}$/i.test(v)) throw notFound();
  return v;
}

// Help articles, for the Help screen. The coach reads the same ones.
route('help', 'help', {
  GET: {
    access: 'user',
    handler: async () => FAQ.map(({ id, title, body }) => ({ id, title, body })),
  },
});
