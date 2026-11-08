-- The AI coach (success criteria AI1-AI7, G1) and site settings (S1).

-- Every question and answer, kept on the server so the history follows the person to any device
-- (G1). portal says which side asked: a student about their own game, or an instructor about
-- their students.
create table coach_messages (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users on delete cascade,
  portal       text not null check (portal in ('student', 'instructor')),
  role         text not null check (role in ('user', 'coach')),
  body         text not null check (length(body) between 1 and 8000),
  -- For coach answers: where the answer came from.
  --   notes: the person's lesson notes      not_in_notes: the notes don't cover it
  --   general: general golf advice the student asked for (never presented as the instructor's)
  --   faq: help articles                   action: proposed or finished an action
  --   settings: sent to a settings screen  off_topic: declined, not about golf or the app
  kind         text check (kind in ('notes', 'not_in_notes', 'general', 'faq', 'action', 'settings', 'off_topic', 'students')),
  -- [{ noteId, lessonId, lessonTitle, date, author }] for notes; [{ faqId, title }] for faq
  sources      jsonb not null default '[]',
  -- The answer offers general advice instead (AI2); the student chooses whether to see it.
  offer_general boolean not null default false,
  -- A screen the answer points to, e.g. /settings/security (AI4).
  link         text,
  created_at   timestamptz not null default now()
);
create index coach_messages_user on coach_messages (user_id, portal, created_at desc);

-- Changes the coach proposes. Nothing happens until the person confirms (AI3).
create table coach_actions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users on delete cascade,
  message_id   uuid not null references coach_messages on delete cascade,
  portal       text not null check (portal in ('student', 'instructor')),
  kind         text not null,
  params       jsonb not null,
  summary      text not null,
  status       text not null default 'proposed' check (status in ('proposed', 'done', 'cancelled', 'failed')),
  result       text,
  created_at   timestamptz not null default now(),
  decided_at   timestamptz
);
create index coach_actions_message on coach_actions (message_id);

-- Questions per person per day, for the daily limit (a guard against running up AI costs).
create table coach_usage (
  user_id    uuid not null references users on delete cascade,
  day        date not null,
  questions  integer not null default 0,
  primary key (user_id, day)
);

-- Site settings that follow the person across devices (S1).
create table user_settings (
  user_id          uuid primary key references users on delete cascade,
  theme            text not null default 'system' check (theme in ('system', 'light', 'dark')),
  -- IANA zone, e.g. America/Chicago. Null means the device's own zone.
  time_zone        text check (length(time_zone) <= 64),
  notify_messages  boolean not null default true,
  notify_lessons   boolean not null default true,
  notify_platform  boolean not null default true,
  updated_at       timestamptz not null default now()
);

-- Word search over golf notes, for the coach to find the right lessons.
alter table golf_notes add column search tsvector generated always as (to_tsvector('english', body)) stored;
create index golf_notes_search on golf_notes using gin (search);
