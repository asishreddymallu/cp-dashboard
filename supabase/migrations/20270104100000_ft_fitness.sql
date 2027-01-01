-- Fitness (docs/FITNESS-FOOD.md): the exercises you do, the workouts of the
-- weekly split you define and their targets, the week itself, and the
-- sessions and sets you log. Fitness tables start with ft_, as each
-- module's do. Nothing is seeded: it starts empty.
--
-- Access is every module's: signed out nothing, the owner reads through RLS,
-- and only the server's secret key (service_role) writes, after the owner
-- check. Days are India-time dates and usual times India clock times (no
-- daylight saving), so the phone app's later reminders can read them as
-- they are.

-- An exercise you do. One row per lift, so its progress follows it through
-- every workout. Archived, not deleted, once it has history.
create table public.ft_exercises (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Two active exercises can't share a name, in any case.
create unique index ft_exercises_name_active on public.ft_exercises (lower(name))
  where archived_at is null;

-- A workout of the split: Push, Pull, Legs. One workout can be on several days.
create table public.ft_workouts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index ft_workouts_name_active on public.ft_workouts (lower(name))
  where archived_at is null;

-- A workout's exercises, in order, each with its targets.
create table public.ft_workout_exercises (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.ft_workouts (id) on delete cascade,
  -- An exercise in a workout can't be deleted: take it out of the workout first.
  exercise_id uuid not null references public.ft_exercises (id) on delete restrict,
  position smallint not null check (position between 1 and 50),
  target_sets smallint not null check (target_sets between 1 and 10),
  -- 8 reps, or 8 to 12: the high end is null for a fixed count.
  target_reps_low smallint not null check (target_reps_low between 1 and 100),
  target_reps_high smallint check (target_reps_high between 1 and 100),
  -- Null: no target weight (a bodyweight exercise, or none set).
  target_weight_kg numeric(6, 2) check (target_weight_kg > 0 and target_weight_kg <= 1000),
  -- The rest timer after each set.
  rest_seconds smallint not null default 90 check (rest_seconds between 15 and 600),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ft_workout_exercises_reps_range
    check (target_reps_high is null or target_reps_high > target_reps_low)
);

create index ft_workout_exercises_workout on public.ft_workout_exercises (workout_id, position);
create index ft_workout_exercises_exercise on public.ft_workout_exercises (exercise_id);

-- The week: which workout is on which day. ISO weekdays, as Postgres's
-- extract(isodow ...) counts them: 1 is Monday, 7 Sunday. A day with no
-- row is a rest day.
create table public.ft_split_days (
  weekday smallint primary key check (weekday between 1 and 7),
  -- A workout on the week can't be deleted: take it off the week first.
  workout_id uuid not null references public.ft_workouts (id) on delete restrict,
  -- When you usually train that day, India time: for the phone app's reminders.
  usual_time time,
  updated_at timestamptz not null default now()
);

-- A workout on a day: open while you log it, then done or skipped. Made when
-- its first set is logged, another workout is picked for the day, or it's
-- finished or skipped. The server takes any of the last 7 days.
create table public.ft_sessions (
  id uuid primary key default gen_random_uuid(),
  -- The India-time day it counts for.
  day date not null,
  -- A workout with sessions can't be deleted: archive it to keep them.
  workout_id uuid not null references public.ft_workouts (id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'done', 'skipped')),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ft_sessions_once_a_day unique (day, workout_id),
  constraint ft_sessions_finished_when_done check ((status = 'done') = (finished_at is not null))
);

create index ft_sessions_workout on public.ft_sessions (workout_id);

-- A set you logged. The page numbers its sets, so logging one twice (a
-- double tap, a retry) writes the same row.
create table public.ft_sets (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.ft_sessions (id) on delete cascade,
  -- An exercise with logged sets can't be deleted: archive it to keep its history.
  exercise_id uuid not null references public.ft_exercises (id) on delete restrict,
  set_number smallint not null check (set_number between 1 and 30),
  reps smallint not null check (reps between 1 and 200),
  -- Null: no weight (a bodyweight set).
  weight_kg numeric(6, 2) check (weight_kg > 0 and weight_kg <= 1000),
  logged_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ft_sets_once unique (session_id, exercise_id, set_number)
);

-- Progress reads a lift's sets (ordered by their session's day, not logged_at,
-- since a session can be filled in days later).
create index ft_sets_exercise on public.ft_sets (exercise_id);

revoke all on table public.ft_exercises, public.ft_workouts, public.ft_workout_exercises,
  public.ft_split_days, public.ft_sessions, public.ft_sets
  from anon, authenticated;
grant select on table public.ft_exercises, public.ft_workouts, public.ft_workout_exercises,
  public.ft_split_days, public.ft_sessions, public.ft_sets
  to authenticated;
grant all on table public.ft_exercises, public.ft_workouts, public.ft_workout_exercises,
  public.ft_split_days, public.ft_sessions, public.ft_sets
  to service_role;

alter table public.ft_exercises enable row level security;
alter table public.ft_workouts enable row level security;
alter table public.ft_workout_exercises enable row level security;
alter table public.ft_split_days enable row level security;
alter table public.ft_sessions enable row level security;
alter table public.ft_sets enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.ft_exercises
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.ft_workouts
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.ft_workout_exercises
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.ft_split_days
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.ft_sessions
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.ft_sets
  for select to authenticated using ((select private.is_owner()));
