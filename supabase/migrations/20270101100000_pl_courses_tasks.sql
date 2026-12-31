-- Planner part 1: courses, and the deadlines and to-dos that hang off them
-- (docs/PLANNER.md). Planner tables start with pl_, as each module's do.
--
-- Access is the same as for the cp_ tables: anon gets nothing; authenticated
-- gets SELECT, which RLS narrows to the owner; writes come only from the
-- server with the secret key, as service_role, after the owner check.

-- A course you take. Attendance and Exams will hang off these too.
create table public.pl_courses (
  id uuid primary key default gen_random_uuid(),
  -- The institute's code, upper case: CS2233.
  code text not null unique check (code ~ '^[A-Z0-9]{2,12}$'),
  name text not null check (char_length(name) between 1 and 120),
  -- What quick add matches, in any case: DS.
  short_name text not null check (short_name ~ '^[A-Za-z][A-Za-z0-9]{0,7}$'),
  credits numeric(3, 1) check (credits >= 0 and credits <= 20),
  professor text check (char_length(professor) between 1 and 120),
  -- One of the Planner's eight course colours (docs/DESIGN.md), always shown with the short name.
  colour text not null check (colour in ('red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'pink')),
  -- Planner part 2's IITH slot system: the slot, and the segments (1 to 6) the course runs in.
  slot text check (slot ~ '^[A-Z0-9]{1,4}$'),
  segment_from smallint check (segment_from between 1 and 6),
  segment_to smallint check (segment_to between 1 and 6),
  room text check (char_length(room) between 1 and 40),
  -- Archived: out of quick add and the course pickers; its tasks keep it.
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pl_courses_segments_check check (
    (segment_from is null and segment_to is null)
    or (segment_from is not null and segment_to is not null and segment_from <= segment_to)
  )
);

-- Two active courses can't share a short name, or quick add couldn't tell them apart.
create unique index pl_courses_short_name_active on public.pl_courses (lower(short_name))
  where archived_at is null;

-- A deadline (assignment, quiz, lab, project, exam) or a to-do (task).
create table public.pl_tasks (
  id uuid primary key default gen_random_uuid(),
  course_id uuid references public.pl_courses (id) on delete restrict,
  kind text not null check (kind in ('assignment', 'quiz', 'lab', 'project', 'exam', 'task')),
  title text not null check (char_length(title) between 1 and 200),
  due_at timestamptz,
  -- Due on a day rather than at a time: due_at is then 23:59 India time that day.
  due_all_day boolean not null default false,
  estimate_minutes integer check (estimate_minutes between 1 and 10080),
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  done_at timestamptz,
  notes text check (char_length(notes) <= 5000),
  -- How it was added: by hand, from a quick-add line, or from a pasted announcement.
  source text not null default 'manual' check (source in ('manual', 'quick_add', 'paste')),
  -- Deleted, with a few seconds to undo: kept, and shown nowhere.
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pl_tasks_deadline_complete check (kind = 'task' or (course_id is not null and due_at is not null)),
  constraint pl_tasks_all_day_has_day check (due_at is not null or not due_all_day),
  constraint pl_tasks_done_when_done check ((status = 'done') = (done_at is not null))
);

-- The lists read what's still open, by due date.
create index pl_tasks_open_by_due on public.pl_tasks (due_at)
  where status <> 'done' and deleted_at is null;
create index pl_tasks_course on public.pl_tasks (course_id);

revoke all on table public.pl_courses, public.pl_tasks from anon, authenticated;
grant select on table public.pl_courses, public.pl_tasks to authenticated;
grant all on table public.pl_courses, public.pl_tasks to service_role;

alter table public.pl_courses enable row level security;
alter table public.pl_tasks enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.pl_courses
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.pl_tasks
  for select to authenticated using ((select private.is_owner()));
