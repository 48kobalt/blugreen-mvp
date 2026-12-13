-- LGL-01: which version of the Disclaimer and terms each account accepted, and when. A new
-- version (for example the attorney's final wording) asks everyone again.
alter table users
  add column terms_version text check (length(terms_version) <= 40),
  add column terms_accepted_at timestamptz;
