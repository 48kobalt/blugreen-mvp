-- Profile details, messaging, and sample-data flags on the rows a seed attaches to real accounts.

-- Shared by both portals. Editable by the account itself.
alter table users add column birthday date;
alter table users add column phone text check (length(phone) <= 30);
alter table student_profiles add column bio text check (length(bio) <= 4000);

-- Direct messages. A student and their instructor can message each other. An admin can send
-- as "Site Admin" to anyone, and anyone can write to Site Admin; Site Admin is a shared
-- inbox that every admin sees, not a person.
create table messages (
  id              uuid primary key default gen_random_uuid(),
  sender_id       uuid references users on delete set null,
  -- Null when the message is to Site Admin.
  recipient_id    uuid references users on delete cascade,
  from_site_admin boolean not null default false,
  to_site_admin   boolean not null default false,
  body            text not null check (length(body) between 1 and 4000),
  read_at         timestamptz,
  is_seed         boolean not null default false,
  created_at      timestamptz not null default now(),
  check (to_site_admin = (recipient_id is null)),
  check (not (from_site_admin and to_site_admin))
);
create index messages_recipient on messages (recipient_id, created_at desc);
create index messages_sender on messages (sender_id, created_at desc);
create index messages_site_admin on messages (created_at desc) where from_site_admin or to_site_admin;

-- Dev sample data attached to a real account (the super user) is flagged too, so a reset
-- removes exactly the sample rows.
alter table instructor_students add column is_seed boolean not null default false;
alter table lesson_types add column is_seed boolean not null default false;
alter table lessons add column is_seed boolean not null default false;
alter table golf_notes add column is_seed boolean not null default false;
