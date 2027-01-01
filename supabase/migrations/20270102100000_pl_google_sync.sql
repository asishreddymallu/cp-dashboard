-- Planner part 3, round 1: the Classroom import and the two-way sync with the
-- "Kernel" Google calendar (docs/PLANNER.md).
--
-- Imported tasks are ordinary pl_tasks, source 'classroom': the owner reads
-- them like every task. The bookkeeping below is the server's only, as
-- pl_google_connection is: no signed-in role reads it, the owner included.

alter table public.pl_tasks drop constraint pl_tasks_source_check;
alter table public.pl_tasks add constraint pl_tasks_source_check
  check (source in ('manual', 'quick_add', 'paste', 'classroom'));

-- Every Classroom course the import has seen, and what to do with it.
create table public.pl_classroom_courses (
  classroom_id text primary key check (char_length(classroom_id) between 1 and 64),
  name text not null check (char_length(name) between 1 and 750),
  section text check (char_length(section) <= 750),
  -- When Classroom made the course: the semester filter's fallback.
  created_in_classroom timestamptz,
  -- The Kernel course its coursework goes to: matched by code, or linked by hand.
  course_id uuid references public.pl_courses (id) on delete set null,
  -- auto: the semester filter decides; include or skip: the owner did.
  decision text not null default 'auto' check (decision in ('auto', 'include', 'skip')),
  last_seen_at timestamptz not null default now()
);

-- Every piece of coursework imported or waiting, once: how the import never makes duplicates.
create table public.pl_classroom_work (
  coursework_id text primary key check (char_length(coursework_id) between 1 and 64),
  classroom_id text not null references public.pl_classroom_courses (classroom_id) on delete cascade,
  -- The task it became; null while its Classroom course has no Kernel course.
  task_id uuid unique references public.pl_tasks (id) on delete set null,
  -- What Classroom said last time: a later change in Classroom updates the
  -- task; otherwise the owner's own edits stay.
  title text not null check (char_length(title) between 1 and 3000),
  due_at timestamptz not null,
  due_all_day boolean not null,
  submission_state text check (char_length(submission_state) <= 40),
  -- Whether Classroom marked the task done (turned in), so unsubmitting can undo only that.
  done_by_classroom boolean not null default false,
  link text check (char_length(link) <= 2048),
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index pl_classroom_work_waiting on public.pl_classroom_work (classroom_id) where task_id is null;

-- Each task's event on the Kernel calendar, and how both looked at the last sync.
create table public.pl_calendar_events (
  task_id uuid primary key references public.pl_tasks (id) on delete cascade,
  event_id text not null unique check (char_length(event_id) between 1 and 1024),
  etag text check (char_length(etag) <= 256),
  -- The event's time as last synced: a timed event's start and end, or an all-day event's day.
  start_at timestamptz,
  end_at timestamptz,
  all_day date,
  -- The task's updated_at at the last sync: a later one means Kernel changed it since.
  task_synced_at timestamptz not null,
  -- The event's updated time at the last sync: a later one means Google changed it since.
  event_updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  constraint pl_calendar_events_time_check check (
    (all_day is not null and start_at is null and end_at is null)
    or (all_day is null and start_at is not null and end_at is not null and end_at >= start_at)
  )
);

alter table public.pl_google_connection
  -- Google's bookmark for "what changed on the Kernel calendar since".
  add column calendar_sync_token text check (char_length(calendar_sync_token) <= 4096),
  -- One sync at a time: a run holds this for 90 s.
  add column sync_lease_until timestamptz,
  add column last_import_at timestamptz,
  add column last_import jsonb,
  add column last_sync_at timestamptz,
  add column last_sync jsonb;

revoke all on table public.pl_classroom_courses, public.pl_classroom_work, public.pl_calendar_events
  from anon, authenticated;
grant all on table public.pl_classroom_courses, public.pl_classroom_work, public.pl_calendar_events
  to service_role;

-- On, with no policies: only service_role, which bypasses RLS, gets in.
alter table public.pl_classroom_courses enable row level security;
alter table public.pl_classroom_work enable row level security;
alter table public.pl_calendar_events enable row level security;

-- Every 10 minutes, pg_cron and pg_net POST to /api/sync/google with the cron
-- secret: it syncs the calendar every run and imports Classroom every 2 hours.
-- The route's address lives in Vault as google_sync_url; the secret is the
-- Codeforces sync's, cf_sync_secret (both are CRON_SECRET). Until both exist
-- the job does nothing.
create function private.invoke_google_sync()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  sync_url text;
  sync_secret text;
begin
  select decrypted_secret into sync_url
  from vault.decrypted_secrets where name = 'google_sync_url';
  select decrypted_secret into sync_secret
  from vault.decrypted_secrets where name = 'cf_sync_secret';
  if sync_url is null or sync_secret is null then
    return null; -- not switched on yet
  end if;
  -- Wait a little longer than the route's 60 s maxDuration for its reply.
  return net.http_post(
    url := sync_url,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || sync_secret,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 70000
  );
end;
$$;

-- Only the cron job calls it, as postgres, the function's owner.
revoke all on function private.invoke_google_sync() from public, anon, authenticated, service_role;

-- 5 minutes after each Codeforces sync, so the two never start together.
select cron.schedule(
  'google-sync',
  '5-59/10 * * * *',
  'select private.invoke_google_sync()'
);
