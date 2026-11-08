-- Round 2 accounts (A2, A5, P1, P2).

-- A2: BluGreen is for adults. An account whose owner gives a birthday under 18 is blocked.
alter table users add column blocked_reason text check (blocked_reason in ('under_18'));

-- P1: profile photo, kept privately in Blob Storage (uploads/photos/<user id>) and served only
-- through the API to signed-in people.
alter table users add column photo_updated_at timestamptz;

-- A5: when an instructor deletes their account, each student keeps their lessons and lesson
-- notes, with a "former instructor" label. So lessons no longer disappear with the instructor,
-- and the names they showed are kept.
alter table lessons alter column instructor_id drop not null;
alter table lessons drop constraint lessons_instructor_id_fkey;
alter table lessons add constraint lessons_instructor_id_fkey foreign key (instructor_id) references users on delete set null;
alter table lessons add column former_instructor text;
alter table lessons add column former_lesson_title text;
alter table golf_notes add column former_author text;

-- P2: changing the sign-in email. A 6-digit code goes to the new address; the change happens
-- when it comes back. Only the code's hash is stored.
create table email_changes (
  user_id     uuid primary key references users on delete cascade,
  new_email   text not null check (length(new_email) <= 254),
  code_hash   text not null,
  attempts    integer not null default 0,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);
