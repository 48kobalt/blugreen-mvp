-- Round 2: students and instructors (ST1, ST2, ST4, IN1-IN6), notifications (N1, N2) and
-- calendar sync (C2).

-- ST1: only instructors who choose to be listed appear in the catalogue; where they teach.
alter table instructor_profiles add column listed boolean not null default false;
alter table instructor_profiles add column city text check (length(city) <= 100);
alter table instructor_profiles add column region text check (length(region) <= 100);

-- ST4: when an instructor teaches. Weekly hours in their own time zone, plus time off.
create table instructor_availability (
  id             uuid primary key default gen_random_uuid(),
  instructor_id  uuid not null references users on delete cascade,
  weekday        smallint not null check (weekday between 0 and 6),          -- 0 = Sunday
  start_minute   integer not null check (start_minute between 0 and 1439),   -- minutes after midnight
  end_minute     integer not null check (end_minute between 1 and 1440),
  check (end_minute > start_minute)
);
create index instructor_availability_instructor on instructor_availability (instructor_id);
alter table instructor_profiles add column time_zone text check (length(time_zone) <= 64);

create table instructor_time_off (
  id             uuid primary key default gen_random_uuid(),
  instructor_id  uuid not null references users on delete cascade,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  note           text check (length(note) <= 200),
  check (ends_at > starts_at)
);
create index instructor_time_off_instructor on instructor_time_off (instructor_id, ends_at);

-- The time the student picked from the instructor's availability.
alter table lessons add column requested_start timestamptz;

-- IN5: whether the current instructor may see what the student did with earlier instructors.
alter table instructor_students add column shares_history boolean not null default true;

create table student_transfers (
  id                      uuid primary key default gen_random_uuid(),
  student_id              uuid not null references users on delete cascade,
  from_instructor_id      uuid references users on delete set null,
  to_instructor_id        uuid not null references users on delete cascade,
  status                  text not null default 'pending' check (status in ('pending', 'completed', 'declined', 'cancelled')),
  student_accepted_at     timestamptz,
  instructor_accepted_at  timestamptz,
  share_history           boolean,
  created_at              timestamptz not null default now(),
  decided_at              timestamptz
);
create unique index student_transfers_one_pending on student_transfers (student_id) where status = 'pending';

-- IN1, IN2: an instructor's invitation. The token is in the link and QR code; it connects whoever
-- opens it to the instructor, and lets a new person sign up without an invite code.
create table invitations (
  id             uuid primary key default gen_random_uuid(),
  instructor_id  uuid not null references users on delete cascade,
  token          text not null unique,
  method         text not null check (method in ('qr', 'link', 'email', 'sms', 'contacts')),
  email          text check (length(email) <= 254),
  phone          text check (length(phone) <= 30),
  note           text check (length(note) <= 200),
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  sent_at        timestamptz,
  accepted_by    uuid references users on delete set null,
  accepted_at    timestamptz,
  cancelled_at   timestamptz
);
create index invitations_instructor on invitations (instructor_id, created_at desc);
alter table users add column invitation_id uuid references invitations on delete set null;

-- N1: in-app notifications, kept 90 days.
create table notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users on delete cascade,
  kind        text not null check (kind in ('message', 'lesson', 'summary', 'invitation', 'student', 'platform')),
  title       text not null check (length(title) <= 200),
  body        text check (length(body) <= 1000),
  link        text check (length(link) <= 300),
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user on notifications (user_id, created_at desc);

-- N2: browser push subscriptions (Home Screen web app on iPhone, any browser elsewhere).
create table push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users on delete cascade,
  endpoint    text not null unique check (length(endpoint) <= 1000),
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);

-- C2: the private calendar link. Only its hash is kept; a new link replaces the old one.
alter table users add column calendar_token_hash text unique;
