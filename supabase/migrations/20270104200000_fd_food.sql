-- Food (docs/FITNESS-FOOD.md): your meal plan by day of the week, when you
-- usually have each meal, daily targets you set yourself, and each day's
-- check: every meal done or skipped, every target ticked. No calories and
-- no nutrition: your own plan and checklist. Food tables start with fd_.
-- Nothing is seeded: it starts empty.
--
-- Access is every module's: signed out nothing, the owner reads through RLS,
-- and only the server's secret key (service_role) writes, after the owner
-- check. Days are India-time dates and usual times India clock times, for
-- the phone app's later reminders. The server takes checks for today or
-- yesterday only.

-- What you plan to eat, in your own words, per day of the week and meal.
-- ISO weekdays: 1 is Monday, 7 Sunday. No row: nothing planned.
create table public.fd_plan_meals (
  weekday smallint not null check (weekday between 1 and 7),
  meal text not null check (meal in ('breakfast', 'lunch', 'snacks', 'dinner')),
  plan text not null check (char_length(plan) between 1 and 300),
  updated_at timestamptz not null default now(),
  primary key (weekday, meal)
);

-- When you usually have a meal, India time: for the phone app's reminders.
-- No row: no usual time.
create table public.fd_meal_times (
  meal text primary key check (meal in ('breakfast', 'lunch', 'snacks', 'dinner')),
  usual_time time not null,
  updated_at timestamptz not null default now()
);

-- A daily target you set yourself, in your own words: "8 glasses of water".
-- Archived, not deleted, once it has been ticked.
create table public.fd_targets (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 60),
  -- The order they're listed in.
  position smallint not null check (position between 1 and 50),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Two active targets can't have the same words, in any case.
create unique index fd_targets_label_active on public.fd_targets (lower(label))
  where archived_at is null;

-- A meal checked on an India-time day: done or skipped. No row: not checked.
create table public.fd_meal_checks (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  meal text not null check (meal in ('breakfast', 'lunch', 'snacks', 'dinner')),
  status text not null check (status in ('done', 'skipped')),
  -- What the plan said that day, kept so the day reads the same after the plan changes.
  plan text check (char_length(plan) between 1 and 300),
  checked_at timestamptz not null default now(),
  constraint fd_meal_checks_once unique (day, meal)
);

-- A target ticked on an India-time day. No row: not ticked.
create table public.fd_target_checks (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  -- A ticked target can't be deleted: archive it to keep its days.
  target_id uuid not null references public.fd_targets (id) on delete restrict,
  checked_at timestamptz not null default now(),
  constraint fd_target_checks_once unique (day, target_id)
);

create index fd_target_checks_target on public.fd_target_checks (target_id);

revoke all on table public.fd_plan_meals, public.fd_meal_times, public.fd_targets,
  public.fd_meal_checks, public.fd_target_checks
  from anon, authenticated;
grant select on table public.fd_plan_meals, public.fd_meal_times, public.fd_targets,
  public.fd_meal_checks, public.fd_target_checks
  to authenticated;
grant all on table public.fd_plan_meals, public.fd_meal_times, public.fd_targets,
  public.fd_meal_checks, public.fd_target_checks
  to service_role;

alter table public.fd_plan_meals enable row level security;
alter table public.fd_meal_times enable row level security;
alter table public.fd_targets enable row level security;
alter table public.fd_meal_checks enable row level security;
alter table public.fd_target_checks enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.fd_plan_meals
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.fd_meal_times
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.fd_targets
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.fd_meal_checks
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.fd_target_checks
  for select to authenticated using ((select private.is_owner()));
