-- SEC-02: changing the sign-in email also needs a code sent to the current address, so an
-- access token alone cannot move the account to someone else's mailbox.
alter table email_changes add column current_code_hash text;
