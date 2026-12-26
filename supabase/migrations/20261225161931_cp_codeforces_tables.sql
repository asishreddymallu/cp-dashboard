-- Milestone 3: the Codeforces tables, owner-only row-level security, and the
-- indexes the milestone 4 analytics will lean on.
--
-- Naming: this dashboard's tables and views carry a cp_ prefix, because other
-- modules (planner, fitness, food) will share this database. app_owner and
-- private.is_owner() belong to every module, so they carry none.
--
-- Access: anon (signed out) gets nothing. authenticated gets SELECT only, and
-- RLS narrows that to the owner. Writes come only from the server with the
-- secret key, as service_role, which bypasses RLS.

-- Shared by every module: who the owner is ---------------------------------

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- One row: the Supabase user id from OWNER_USER_ID. The server writes it on
-- every sync, so the id never has to be committed to this public repo.
create table public.app_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null
);
alter table public.app_owner enable row level security;
revoke all on table public.app_owner from anon, authenticated;
grant all on table public.app_owner to service_role;

-- True when the signed-in user is the owner. Security definer so it can read
-- app_owner, which the API roles can't; search_path is pinned so nothing on
-- the caller's path can stand in for the tables it names.
create function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_owner where user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_owner() from public;
grant execute on function private.is_owner() to authenticated;

-- Codeforces tables ---------------------------------------------------------
-- Every row carries the platform ('cf' now; 'lc' and 'ac' in version 2).

create table public.cp_accounts (
  platform text primary key check (platform in ('cf', 'lc', 'ac')),
  handle text not null,
  last_synced_at timestamptz,
  -- Held while a sync runs, so the cron job and "Sync now" never overlap.
  sync_lease_until timestamptz
);

create table public.cp_problems (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  problem_id text not null,          -- e.g. '1985F'
  contest_id text,
  problem_index text,
  name text not null,
  rating integer,                    -- null until Codeforces rates it
  tags text[] not null default '{}',
  solved_count integer,
  url text not null,
  primary key (platform, problem_id)
);

create table public.cp_submissions (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  submission_id bigint not null,
  problem_id text not null,
  contest_id text,
  verdict text not null,             -- Codeforces' codes: OK, WRONG_ANSWER, TESTING...
  time_ms integer,
  memory_kb integer,
  language text not null,
  submitted_at timestamptz not null,
  in_contest boolean not null,
  participant_type text,             -- CONTESTANT, PRACTICE, VIRTUAL...
  passed_test_count integer,
  primary key (platform, submission_id),
  foreign key (platform, problem_id) references public.cp_problems (platform, problem_id)
);

create table public.cp_contests (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  contest_id text not null,
  name text not null,
  phase text not null,               -- BEFORE, CODING, FINISHED...
  start_at timestamptz,
  duration_s integer not null,
  registered boolean,                -- null: unknown; Codeforces' API can't tell
  primary key (platform, contest_id)
);

create table public.cp_rating_changes (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  contest_id text not null,
  contest_name text not null,
  rank integer not null,
  old_rating integer not null,
  new_rating integer not null,
  rated_at timestamptz not null,
  primary key (platform, contest_id)
);

-- One row per platform and resource (submissions, rating, contests,
-- problemset), so each has its own cursor, schedule and last error.
create table public.cp_sync_state (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  resource text not null,
  cursor text,                       -- submissions: the highest id stored
  last_run_at timestamptz,
  last_success_at timestamptz,
  last_error text,                   -- null once the latest run succeeded
  primary key (platform, resource)
);

insert into public.cp_accounts (platform, handle) values ('cf', 'Asish_Uchiha');

-- Indexes for the milestone 4 analytics -------------------------------------

-- Also serves a problem's submissions newest first, and its first Accepted.
create index cp_submissions_problem_idx on public.cp_submissions (platform, problem_id, submitted_at desc);
create index cp_submissions_verdict_idx on public.cp_submissions (platform, verdict, submitted_at desc);
create index cp_submissions_submitted_at_idx on public.cp_submissions (platform, submitted_at desc);
create index cp_problems_rating_idx on public.cp_problems (platform, rating);
create index cp_problems_tags_idx on public.cp_problems using gin (tags);

-- Views ---------------------------------------------------------------------
-- security_invoker: a view reads with its caller's rights, so RLS still applies.

-- The first Accepted of each problem.
create view public.cp_solved_problems
with (security_invoker = on) as
select platform, problem_id, min(submitted_at) as first_solved_at
from public.cp_submissions
where verdict = 'OK'
group by platform, problem_id;

-- India-time calendar days with at least one Accepted, for the solve streak.
create view public.cp_accepted_days
with (security_invoker = on) as
select distinct platform, (submitted_at at time zone 'Asia/Kolkata')::date as day
from public.cp_submissions
where verdict = 'OK';

-- Access --------------------------------------------------------------------

revoke all on table
  public.cp_accounts, public.cp_problems, public.cp_submissions, public.cp_contests,
  public.cp_rating_changes, public.cp_sync_state, public.cp_solved_problems,
  public.cp_accepted_days
from anon, authenticated;

grant select on table
  public.cp_accounts, public.cp_problems, public.cp_submissions, public.cp_contests,
  public.cp_rating_changes, public.cp_sync_state, public.cp_solved_problems,
  public.cp_accepted_days
to authenticated;

grant all on table
  public.cp_accounts, public.cp_problems, public.cp_submissions, public.cp_contests,
  public.cp_rating_changes, public.cp_sync_state, public.cp_solved_problems,
  public.cp_accepted_days
to service_role;

alter table public.cp_accounts enable row level security;
alter table public.cp_problems enable row level security;
alter table public.cp_submissions enable row level security;
alter table public.cp_contests enable row level security;
alter table public.cp_rating_changes enable row level security;
alter table public.cp_sync_state enable row level security;

-- Read-only for the owner. There are no write policies: with RLS on, that
-- refuses every write that doesn't come from service_role.
create policy "Owner reads" on public.cp_accounts
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_problems
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_submissions
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_contests
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_rating_changes
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_sync_state
  for select to authenticated using ((select private.is_owner()));
