-- Round 2 (QA feedback of 2026-10-19): invite codes before sign-up, and accounts the admin
-- creates, edits and removes.

-- Per-person invite codes. While REQUIRE_ACCESS_CODE is on, a new account needs an unused
-- code, unless the admin created the account. Codes are not secrets: each opens one sign-up,
-- so the admin can see and copy them, and revoke any that are unused.
create table access_codes (
  id          uuid primary key default gen_random_uuid(),
  -- 8 characters from an alphabet without look-alikes, stored without the dash.
  code        text not null unique check (code ~ '^[2-9A-HJ-NP-Z]{8}$'),
  -- Who the code is for, so the admin can tell codes apart.
  label       text not null default '' check (length(label) <= 200),
  created_by  uuid references users on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz,
  revoked_at  timestamptz,
  used_by     uuid references users on delete set null,
  used_at     timestamptz
);
create index access_codes_created on access_codes (created_at desc);

-- How an account came to be: through an invite code, or created by an admin.
alter table users add column access_code_id uuid references access_codes on delete set null;
alter table users add column created_by uuid references users on delete set null;
