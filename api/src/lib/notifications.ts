import webpush from 'web-push';
import { db } from './db.js';

// In-app notifications (N1), also sent as push alerts to devices that turned them on (N2).
// Each person's Settings decide which kinds reach them.

export type Kind = 'message' | 'lesson' | 'summary' | 'invitation' | 'student' | 'platform';

export interface Notice {
  kind: Kind;
  title: string;
  body?: string;
  /** The screen it opens, e.g. /student/messages?with=<id>. */
  link?: string;
}

// Which setting covers each kind.
const SETTING: Record<Kind, 'notify_messages' | 'notify_lessons' | 'notify_platform'> = {
  message: 'notify_messages',
  lesson: 'notify_lessons',
  summary: 'notify_lessons',
  invitation: 'notify_lessons',
  student: 'notify_lessons',
  platform: 'notify_platform',
};

export interface PushSender {
  send(sub: { endpoint: string; p256dh: string; auth: string }, payload: string): Promise<'ok' | 'gone'>;
}

const webPushSender: PushSender = {
  async send(sub, payload) {
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    if (!pub || !priv) return 'ok'; // push not set up; in-app still works
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
        vapidDetails: { subject: process.env.VAPID_SUBJECT || 'mailto:support@blugreengolf.com', publicKey: pub, privateKey: priv },
        TTL: 3600,
      });
      return 'ok';
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) return 'gone';
      console.error('Push failed', code, (err as Error).message);
      return 'ok';
    }
  },
};

let sender: PushSender = webPushSender;
export function setPushForTests(s: PushSender | undefined): void {
  sender = s ?? webPushSender;
}

/** Notifies each person, if their settings allow it. Never throws: a notice must not fail the change behind it. */
export async function notify(userIds: string | string[], n: Notice): Promise<void> {
  const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])].filter(Boolean);
  if (!ids.length) return;
  try {
    const pool = await db();
    const col = SETTING[n.kind];
    const r = await pool.query<{ user_id: string }>(
      `insert into notifications (user_id, kind, title, body, link)
       select u.id, $2, $3, $4, $5 from users u left join user_settings s on s.user_id = u.id
        where u.id = any($1::uuid[]) and coalesce(s.${col}, true)
       returning user_id`,
      [ids, n.kind, n.title.slice(0, 200), n.body?.slice(0, 1000) ?? null, n.link ?? null],
    );
    const reached = r.rows.map((x) => x.user_id);
    if (!reached.length) return;
    const subs = await pool.query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
      'select id, endpoint, p256dh, auth from push_subscriptions where user_id = any($1::uuid[])',
      [reached],
    );
    const payload = JSON.stringify({ title: n.title, body: n.body ?? '', link: n.link ?? '/' });
    await Promise.all(
      subs.rows.map(async (s) => {
        if ((await sender.send(s, payload)) === 'gone') await pool.query('delete from push_subscriptions where id = $1', [s.id]);
      }),
    );
  } catch (err) {
    console.error('Notification failed', err);
  }
}

/** The last 90 days, newest first. */
export async function listNotifications(userId: string) {
  const r = await (await db()).query(
    `select id, kind, title, body, link, read_at as "readAt", created_at as "createdAt"
       from notifications where user_id = $1 and created_at > now() - interval '90 days'
      order by created_at desc limit 200`,
    [userId],
  );
  return r.rows;
}

export async function unreadCount(userId: string): Promise<number> {
  const r = await (await db()).query<{ n: number }>(
    `select count(*)::int n from notifications where user_id = $1 and read_at is null and created_at > now() - interval '90 days'`,
    [userId],
  );
  return r.rows[0].n;
}

/** Marks some (ids) or all as read. */
export async function markNotificationsRead(userId: string, ids?: string[]): Promise<void> {
  await (await db()).query(
    `update notifications set read_at = now() where user_id = $1 and read_at is null and ($2::uuid[] is null or id = any($2::uuid[]))`,
    [userId, ids ?? null],
  );
}

export async function savePushSubscription(userId: string, s: { endpoint: string; p256dh: string; auth: string }) {
  await (await db()).query(
    `insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)
     on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    [userId, s.endpoint, s.p256dh, s.auth],
  );
}

export async function removePushSubscription(userId: string, endpoint: string) {
  await (await db()).query('delete from push_subscriptions where user_id = $1 and endpoint = $2', [userId, endpoint]);
}

/** Where a person reads messages from someone: the instructor portal for their students' messages. */
export async function messagesLink(recipientId: string, senderId: string | null): Promise<string> {
  if (!senderId) return '/student/messages?with=site-admin';
  const r = await (await db()).query('select 1 from instructor_students where instructor_id = $1 and student_id = $2', [recipientId, senderId]);
  return `/${r.rowCount ? 'instructor' : 'student'}/messages?with=${senderId}`;
}
