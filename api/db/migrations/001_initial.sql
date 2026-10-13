-- BluGreen MVP schema, version 1.
-- Sign-in lives in the Entra External ID tenant; this database keeps only the account's
-- object id and email, plus everything the app itself owns.

create table users (
  id            uuid primary key default gen_random_uuid(),
  -- External ID object id (the token's oid claim). Dev seed rows use 'seed:<key>' until a
  -- matching test login claims them.
  external_id   text not null unique,
  email         text,
  display_name  text not null default '',
  -- Dev sample data. A seed reset deletes these rows and everything that hangs off them.
  is_seed       boolean not null default false,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz
);
create index users_email_lower on users (lower(email));

create table user_roles (
  user_id     uuid not null references users on delete cascade,
  role        text not null check (role in ('student', 'instructor', 'admin')),
  granted_at  timestamptz not null default now(),
  primary key (user_id, role)
);

create table student_profiles (
  user_id        uuid primary key references users on delete cascade,
  handicap       numeric(4, 1) check (handicap between -10 and 54),
  dominant_hand  text check (dominant_hand in ('right', 'left')),
  home_course    text,
  goals          text,
  updated_at     timestamptz not null default now()
);

create table instructor_profiles (
  user_id         uuid primary key references users on delete cascade,
  bio             text,
  location        text,
  specialties     text[] not null default '{}',
  certifications  text,
  updated_at      timestamptz not null default now()
);

-- The secret 6-digit key that lets an account switch to the instructor portal.
-- Only a scrypt hash is stored; the admin sees the key once, when it is issued.
create table instructor_keys (
  user_id          uuid primary key references users on delete cascade,
  key_hash         text not null,
  failed_attempts  integer not null default 0,
  locked_until     timestamptz,
  issued_at        timestamptz not null default now(),
  issued_by        uuid references users on delete set null,
  revoked_at       timestamptz
);

create table instructor_key_events (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references users on delete cascade,
  action    text not null check (action in ('issued', 'revoked', 'unlocked', 'verified', 'failed', 'locked')),
  actor_id  uuid references users on delete set null,
  at        timestamptz not null default now()
);
create index instructor_key_events_user on instructor_key_events (user_id, at desc);

-- An unlocked instructor portal. The client holds the random token for the browser
-- session; only its SHA-256 is stored.
create table portal_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users on delete cascade,
  token_hash  text not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index portal_sessions_user on portal_sessions (user_id);

-- One instructor per student. The student asks; the instructor accepts.
create table instructor_students (
  student_id    uuid primary key references users on delete cascade,
  instructor_id uuid not null references users on delete cascade,
  status        text not null check (status in ('pending', 'active')),
  requested_at  timestamptz not null default now(),
  accepted_at   timestamptz,
  check (student_id <> instructor_id)
);
create index instructor_students_instructor on instructor_students (instructor_id, status);

-- An instructor's lesson catalogue.
create table lesson_types (
  id                uuid primary key default gen_random_uuid(),
  instructor_id     uuid not null references users on delete cascade,
  title             text not null,
  description       text,
  duration_minutes  integer not null check (duration_minutes between 5 and 600),
  price_cents       integer check (price_cents >= 0),
  currency          text not null default 'USD',
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index lesson_types_instructor on lesson_types (instructor_id) where active;

-- A lesson from request to completion.
create table lessons (
  id               uuid primary key default gen_random_uuid(),
  student_id       uuid not null references users on delete cascade,
  instructor_id    uuid not null references users on delete cascade,
  lesson_type_id   uuid references lesson_types on delete set null,
  status           text not null check (status in ('requested', 'scheduled', 'completed', 'cancelled', 'declined')),
  request_note     text,
  preferred_times  text,
  scheduled_start  timestamptz,
  location         text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (status <> 'scheduled' or scheduled_start is not null)
);
create index lessons_student on lessons (student_id, created_at desc);
create index lessons_instructor on lessons (instructor_id, status);

-- Golf notes, usually a speech-to-text transcript, about one student and optionally one
-- lesson. The student and their instructor both see them.
create table golf_notes (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null references users on delete cascade,
  lesson_id       uuid references lessons on delete set null,
  author_id       uuid references users on delete set null,
  source          text not null default 'typed' check (source in ('speech', 'typed')),
  body            text not null check (length(body) between 1 and 20000),
  recording_blob  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index golf_notes_student on golf_notes (student_id, created_at desc);
create index golf_notes_lesson on golf_notes (lesson_id);
