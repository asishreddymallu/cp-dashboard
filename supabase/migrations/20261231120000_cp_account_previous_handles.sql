-- Codeforces lets an account change its handle. The old one then stops
-- working (user.status and user.rating answer "not found") while user.info
-- still maps it to the new one. The sync follows such a rename on its own
-- (lib/codeforces/sync.ts) and keeps the handles the account had before, so
-- a standings line read under an old handle is still marked as yours.
alter table public.cp_accounts
  add column previous_handles text[] not null default '{}';

-- The rename of 31 December 2026, made by hand before the sync could follow
-- one: the handle was updated then, and this keeps the old one. It changes
-- nothing anywhere else.
update public.cp_accounts
set previous_handles = array['Asish_Uchiha']
where platform = 'cf' and handle = 'MalluAsishReddy' and previous_handles = '{}';
