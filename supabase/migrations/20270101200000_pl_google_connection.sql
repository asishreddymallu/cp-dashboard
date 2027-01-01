-- Planner part 3, phase 0: the Google account Kernel is connected to, for
-- the trial of what the owner's IITH Google account allows (docs/PLANNER.md).
--
-- It holds a refresh token, so it's stricter than the other tables: nobody
-- signed in reads it, not even the owner. Only the server, with the secret
-- key (service_role, which bypasses RLS), reads or writes it, after the owner
-- check; the settings page asks the server for what it shows. The token is
-- also encrypted by the server (AES-256-GCM, key GOOGLE_TOKEN_KEY in Vercel)
-- before it gets here, so the database alone never holds a usable token.

create table public.pl_google_connection (
  -- One owner, one connection.
  id smallint primary key default 1 check (id = 1),
  -- Google's account id (the ID token's sub), its email, and its Workspace domain (hd), if any.
  google_sub text not null check (char_length(google_sub) between 1 and 255),
  email text not null check (char_length(email) between 3 and 320 and email like '%@%'),
  hosted_domain text check (char_length(hosted_domain) between 1 and 253),
  -- The scopes Google says were granted, as it returned them.
  scopes text[] not null default '{}',
  -- The refresh token, sealed: v1.<iv>.<tag>.<ciphertext>, each part base64url.
  refresh_token text not null check (refresh_token ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'),
  -- The "Kernel" calendar the trial made, reused on later runs and by part 3.
  kernel_calendar_id text check (char_length(kernel_calendar_id) between 1 and 1024),
  -- The last trial's results, with no tokens in them, and when it ran.
  last_trial jsonb,
  last_trial_at timestamptz,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pl_google_connection_trial_complete check ((last_trial is null) = (last_trial_at is null))
);

revoke all on table public.pl_google_connection from anon, authenticated;
grant all on table public.pl_google_connection to service_role;

-- On, with no policies: anon and authenticated have no grants anyway, and if
-- one were ever added by mistake, RLS would still show them nothing.
alter table public.pl_google_connection enable row level security;
