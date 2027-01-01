-- Planner: Codeforces rounds in Tasks, Due soon and on the Kernel calendar
-- (docs/PLANNER.md). The rounds stay in Practice's cp_contests, which the
-- Codeforces sync keeps up to date (reschedules, and cancellations, which
-- leave the list): the Planner reads them there. It keeps only which rounds
-- you want, and each one's event on the Kernel calendar.
--
-- A round is in the Planner when you included it; out when you skipped it;
-- otherwise in when you're registered or its type is switched on.

-- The types of round in the Planner by default: cp_round_type()'s values.
-- Every type but pure Div. 1 is in to start with: Div. 1 + Div. 2, Global and
-- the others (Good Bye, Hello) are rated for everyone.
create table public.pl_contest_types (
  round_type text primary key
    check (round_type in ('div1', 'div2', 'div3', 'div4', 'div12', 'edu', 'global', 'other')),
  included boolean not null
);

insert into public.pl_contest_types (round_type, included) values
  ('div1', false),
  ('div2', true),
  ('div3', true),
  ('div4', true),
  ('div12', true),
  ('edu', true),
  ('global', true),
  ('other', true);

-- Your word on one round: include it or skip it, whatever its type says.
-- No row: its type decides. Codeforces rounds only; no foreign key, since a
-- cancelled round leaves cp_contests and its word here then does nothing.
create table public.pl_contest_plans (
  contest_id text primary key check (contest_id ~ '^[0-9]{1,6}$'),
  decision text not null check (decision in ('include', 'skip')),
  decided_at timestamptz not null default now()
);

-- Each round's event on the Kernel calendar, and what Kernel last wrote to
-- it. The server's only, as pl_calendar_events is.
create table public.pl_contest_events (
  contest_id text primary key check (contest_id ~ '^[0-9]{1,6}$'),
  event_id text not null unique check (char_length(event_id) between 1 and 1024),
  etag text check (char_length(etag) <= 256),
  start_at timestamptz not null,
  end_at timestamptz not null,
  -- The round's name, start, end and registration as last written: a
  -- different one means Codeforces changed the round (or you registered) since.
  fingerprint text not null check (char_length(fingerprint) between 1 and 600),
  -- The event's updated time at the last sync: a later one means it was moved or changed in Google.
  event_updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  constraint pl_contest_events_time_check check (end_at > start_at)
);

-- The owner reads the types and plans; only the server's secret key writes.
revoke all on table public.pl_contest_types, public.pl_contest_plans from anon, authenticated;
grant select on table public.pl_contest_types, public.pl_contest_plans to authenticated;
grant all on table public.pl_contest_types, public.pl_contest_plans to service_role;

alter table public.pl_contest_types enable row level security;
alter table public.pl_contest_plans enable row level security;

create policy "Owner reads" on public.pl_contest_types
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.pl_contest_plans
  for select to authenticated using ((select private.is_owner()));

-- The events: no signed-in role reads them, the owner included. RLS on with
-- no policies, so only service_role, which bypasses it, gets in.
revoke all on table public.pl_contest_events from anon, authenticated;
grant all on table public.pl_contest_events to service_role;
alter table public.pl_contest_events enable row level security;
