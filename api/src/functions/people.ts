import { z } from 'zod';
import { calendarFeed, hasCalendarLink, newCalendarLink, revokeCalendarLink } from '../lib/calendar.js';
import {
  acceptInvitation,
  cancelInvitation,
  createInvitation,
  incomingTransfers,
  invitationInfo,
  listInvitations,
  pendingTransferForStudent,
  resendInvitation,
  respondAsInstructor,
  respondAsStudent,
  startTransfer,
} from '../lib/connections.js';
import { created, FileReply, id, route } from '../lib/http.js';
import {
  listNotifications,
  markNotificationsRead,
  removePushSubscription,
  savePushSubscription,
  unreadCount,
} from '../lib/notifications.js';

// Notifications (N1, N2), calendar sync (C2), invitations (IN1, IN2) and transfers (IN5).

route('me-notifications', 'me/notifications', {
  // The last 90 days, newest first, and how many are unread.
  GET: {
    access: 'user',
    handler: async ({ user }) => ({ unread: await unreadCount(user.id), items: await listNotifications(user.id) }),
  },
});

route('me-notifications-read', 'me/notifications/read', {
  // { ids? }: those, or all.
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const { ids } = await ctx.body(z.object({ ids: z.array(z.uuid()).max(200).optional() }));
      await markNotificationsRead(ctx.user.id, ids);
    },
  },
});

// N2: the key a browser needs to subscribe, and saving or removing this device's subscription.
route('push-key', 'push/key', {
  GET: { access: 'user', handler: async () => ({ publicKey: process.env.VAPID_PUBLIC_KEY || null }) },
});

const subscription = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

route('me-push', 'me/push', {
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const s = await ctx.body(subscription);
      await savePushSubscription(ctx.user.id, { endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth });
      return { subscribed: true };
    },
  },
  DELETE: {
    access: 'user',
    handler: async (ctx) => {
      const { endpoint } = await ctx.body(z.object({ endpoint: z.string().max(1000) }));
      await removePushSubscription(ctx.user.id, endpoint);
    },
  },
});

// C2: the private calendar link (POST makes a new one and shows it once; DELETE turns it off).
route('me-calendar-link', 'me/calendar-link', {
  GET: { access: 'user', handler: async ({ user }) => ({ active: await hasCalendarLink(user.id) }) },
  POST: { access: 'user', handler: async ({ user }) => newCalendarLink(user.id) },
  DELETE: { access: 'user', handler: async ({ user }) => revokeCalendarLink(user.id) },
});

// The feed itself: public, found only by its secret link.
route('calendar-feed', 'calendar/{token}', {
  GET: {
    access: 'public',
    handler: async (ctx) => new FileReply(Buffer.from(await calendarFeed(ctx.params.token ?? '')), 'text/calendar; charset=utf-8'),
  },
});

// IN1, IN2: an instructor's invitations.
route('instructor-invitations', 'instructor/invitations', {
  GET: { access: 'instructor', handler: async ({ user }) => listInvitations(user.id) },
  // { method: qr | link | email | sms | contacts, email?, phone?, note? }
  POST: {
    access: 'instructor',
    handler: async (ctx) => {
      const b = await ctx.body(
        z.object({
          method: z.enum(['qr', 'link', 'email', 'sms', 'contacts']),
          email: z.email().max(254).optional(),
          phone: z.string().trim().max(30).optional(),
          note: z.string().trim().max(200).optional(),
        }),
      );
      return created(await createInvitation(ctx.user, b));
    },
  },
});

route('instructor-invitation-resend', 'instructor/invitations/{id}/resend', {
  POST: { access: 'instructor', handler: async (ctx) => resendInvitation(ctx.user, id(ctx)) },
});

route('instructor-invitation', 'instructor/invitations/{id}', {
  DELETE: { access: 'instructor', handler: async (ctx) => cancelInvitation(ctx.user.id, id(ctx)) },
});

// The join page, before sign-in: who invited you.
route('invitation-info', 'invitations/{token}', {
  GET: { access: 'public', handler: async (ctx) => invitationInfo(ctx.params.token ?? '') },
});

// Signed in: become that instructor's student (one confirmation).
route('invitation-accept', 'invitations/{token}/accept', {
  POST: { access: 'user', handler: async (ctx) => acceptInvitation(ctx.user, ctx.params.token ?? '') },
});

// IN5: transfers.
route('instructor-student-transfer', 'instructor/students/{studentId}/transfer', {
  POST: {
    access: 'instructor',
    handler: async (ctx) => {
      const { toInstructorId } = await ctx.body(z.object({ toInstructorId: z.uuid() }));
      return created(await startTransfer(ctx.user, id(ctx, 'studentId'), toInstructorId));
    },
  },
});

route('instructor-transfers', 'instructor/transfers', {
  GET: { access: 'instructor', handler: async ({ user }) => incomingTransfers(user.id) },
});

route('instructor-transfer', 'instructor/transfers/{id}', {
  POST: {
    access: 'instructor',
    handler: async (ctx) => {
      const { accept } = await ctx.body(z.object({ accept: z.boolean() }));
      return respondAsInstructor(ctx.user.id, id(ctx), accept);
    },
  },
});

route('me-transfer', 'me/transfer', {
  GET: { access: 'user', handler: async ({ user }) => pendingTransferForStudent(user.id) },
});

route('me-transfer-respond', 'me/transfer/{id}', {
  // { accept, shareHistory }: shareHistory lets the new instructor see past lessons and notes.
  POST: {
    access: 'user',
    handler: async (ctx) => {
      const b = await ctx.body(z.object({ accept: z.boolean(), shareHistory: z.boolean().default(false) }));
      return respondAsStudent(ctx.user.id, id(ctx), b.accept, b.shareHistory);
    },
  },
});
