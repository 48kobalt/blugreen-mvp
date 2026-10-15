-- Asking to become an instructor. The admin is emailed; on approval the account gets an
-- instructor key, which is emailed to the applicant.
create table instructor_applications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users on delete cascade,
  status          text not null default 'pending'
                    check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  -- What the applicant tells the admin: certifications, where they teach, and so on.
  message         text check (length(message) <= 4000),
  admin_notified  boolean not null default false,
  decided_by      uuid references users on delete set null,
  decided_at      timestamptz,
  decision_note   text check (length(decision_note) <= 2000),
  created_at      timestamptz not null default now()
);
create unique index instructor_applications_one_pending on instructor_applications (user_id) where status = 'pending';
create index instructor_applications_status on instructor_applications (status, created_at);
