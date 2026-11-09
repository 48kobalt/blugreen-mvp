import { db } from './db.js';
import { HttpError, notFound } from './errors.js';
import { messagesLink, notify } from './notifications.js';

// Direct messages. A person sees what they sent as themselves and what was sent to them.
// "Site Admin" is a shared inbox: admins send from it and read what people write to it, and
// those messages never show up in the admin's own personal conversations.

export const SITE_ADMIN = 'site-admin';
export const SITE_ADMIN_NAME = 'Site Admin';

/** A conversation partner: a user id, or Site Admin. */
export type Partner = string; // uuid | 'site-admin'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parsePartner(value: string | null | undefined): Partner {
  if (value === SITE_ADMIN) return SITE_ADMIN;
  if (value && UUID.test(value)) return value.toLowerCase();
  throw new HttpError(400, 'invalid_request', `"with" must be a user id or "${SITE_ADMIN}"`);
}

// The message as one side sees it. $1 is the viewer: a user id, or null for the Site Admin inbox.
const MESSAGE_FIELDS = `
  m.id, m.body, m.created_at as "createdAt", m.read_at as "readAt",
  case when $1::uuid is null then m.from_site_admin else (m.sender_id = $1 and not m.from_site_admin) end as mine,
  json_build_object(
    'id', case when m.from_site_admin then '${SITE_ADMIN}' else m.sender_id::text end,
    'displayName', case when m.from_site_admin then '${SITE_ADMIN_NAME}' else coalesce(s.display_name, 'Former member') end
  ) as "from"`;

// Personal view ($1 = user): partner is Site Admin for any Site Admin message, else the other person.
const PERSONAL = `
  select m.*, case when m.from_site_admin or m.to_site_admin then '${SITE_ADMIN}'
                   when m.sender_id = $1 then m.recipient_id::text
                   else m.sender_id::text end as partner
    from messages m
   where (m.sender_id = $1 and not m.from_site_admin) or m.recipient_id = $1`;

// Site Admin view ($1 = null): partner is the person on the other end.
const INBOX = `
  select m.*, case when m.from_site_admin then m.recipient_id::text else m.sender_id::text end as partner
    from messages m
   where (m.from_site_admin or m.to_site_admin) and $1::uuid is null`;

function view(viewer: string | null) {
  return viewer ? PERSONAL : INBOX;
}

/** Conversations with their latest message and unread count, newest first. */
export async function conversations(viewer: string | null) {
  const r = await (await db()).query(
    `with v as (${view(viewer)}),
          latest as (select distinct on (partner) * from v where partner is not null order by partner, created_at desc)
     select json_build_object(
              'id', l.partner,
              'displayName', case when l.partner = '${SITE_ADMIN}' then '${SITE_ADMIN_NAME}' else coalesce(p.display_name, '') end
            ) as "with",
            (select json_build_object('id', m.id, 'body', m.body, 'createdAt', m.created_at)
               from messages m where m.id = l.id) as "lastMessage",
            (select count(*)::int from v
              where v.partner = l.partner and v.read_at is null
                and case when $1::uuid is null then v.to_site_admin else v.recipient_id = $1 end) as unread
       from latest l
       left join users p on p.id::text = l.partner
      order by l.created_at desc`,
    [viewer],
  );
  return r.rows;
}

/** One conversation, oldest first (the latest 200 messages). */
export async function thread(viewer: string | null, partner: Partner) {
  const r = await (await db()).query(
    `select * from (
       select ${MESSAGE_FIELDS}
         from (${view(viewer)}) m
         left join users s on s.id = m.sender_id
        where m.partner = $2
        order by m.created_at desc limit 200) t
      order by "createdAt"`,
    [viewer, partner],
  );
  return r.rows;
}

/** Marks the viewer's incoming messages in one conversation as read. */
export async function markRead(viewer: string | null, partner: Partner): Promise<{ updated: number }> {
  const r = await (await db()).query(
    `update messages m set read_at = now()
       from (${view(viewer)}) v
      where m.id = v.id and v.partner = $2 and m.read_at is null
        and case when $1::uuid is null then m.to_site_admin else m.recipient_id = $1 end`,
    [viewer, partner],
  );
  return { updated: r.rowCount ?? 0 };
}

/** People this account can message: its instructor, its students, and Site Admin. */
export async function contacts(userId: string) {
  const r = await (await db()).query(
    `select u.id, u.display_name as "displayName", u.photo_updated_at as "photoUpdatedAt",
            case when l.student_id = $1 then 'instructor' else 'student' end as relation
       from instructor_students l
       join users u on u.id = case when l.student_id = $1 then l.instructor_id else l.student_id end
      where l.status = 'active' and (l.student_id = $1 or l.instructor_id = $1)
      order by relation, u.display_name`,
    [userId],
  );
  return [...r.rows, { id: SITE_ADMIN, displayName: SITE_ADMIN_NAME, relation: SITE_ADMIN }];
}

async function messageById(viewer: string | null, messageId: string) {
  const r = await (await db()).query(
    `select ${MESSAGE_FIELDS} from messages m left join users s on s.id = m.sender_id where m.id = $2`,
    [viewer, messageId],
  );
  return r.rows[0];
}

/** A person sends a message to their instructor, one of their students, or Site Admin. */
export async function send(senderId: string, to: Partner, body: string) {
  const pool = await db();
  if (to === SITE_ADMIN) {
    const r = await pool.query<{ id: string }>(
      `insert into messages (sender_id, to_site_admin, body) values ($1, true, $2) returning id`,
      [senderId, body],
    );
    const admins = await pool.query<{ user_id: string }>(`select user_id from user_roles where role = 'admin'`);
    await notify(admins.rows.map((a) => a.user_id), {
      kind: 'message',
      title: `Site Admin inbox: ${await nameOf(senderId)}`,
      body: body.slice(0, 140),
      link: `/admin/inbox?with=${senderId}`,
    });
    return messageById(senderId, r.rows[0].id);
  }
  const linked = await pool.query(
    `select 1 from instructor_students
      where status = 'active'
        and ((student_id = $1 and instructor_id = $2) or (student_id = $2 and instructor_id = $1))`,
    [senderId, to],
  );
  if (!linked.rowCount) throw notFound('You can only message your instructor, your students or Site Admin');
  const r = await pool.query<{ id: string }>(
    `insert into messages (sender_id, recipient_id, body) values ($1, $2, $3) returning id`,
    [senderId, to, body],
  );
  await notify(to, {
    kind: 'message',
    title: `New message from ${await nameOf(senderId)}`,
    body: body.slice(0, 140),
    link: await messagesLink(to, senderId),
  });
  return messageById(senderId, r.rows[0].id);
}

async function nameOf(userId: string): Promise<string> {
  const r = await (await db()).query<{ n: string }>('select display_name n from users where id = $1', [userId]);
  return r.rows[0]?.n || 'someone';
}

/** An admin sends the same message as Site Admin to each recipient. */
export async function sendAsSiteAdmin(adminId: string, recipients: string[], body: string): Promise<{ sent: number }> {
  const unique = [...new Set(recipients.map((r) => r.toLowerCase()))];
  const pool = await db();
  const found = await pool.query<{ id: string }>('select id from users where id = any($1::uuid[])', [unique]);
  if (found.rowCount !== unique.length) throw notFound('One or more recipients do not exist');
  const r = await pool.query(
    `insert into messages (sender_id, recipient_id, from_site_admin, body)
     select $1, id, true, $3 from unnest($2::uuid[]) as id`,
    [adminId, unique, body],
  );
  await notify(unique, { kind: 'message', title: 'Message from Site Admin', body: body.slice(0, 140), link: '/student/messages?with=site-admin' });
  return { sent: r.rowCount ?? 0 };
}
