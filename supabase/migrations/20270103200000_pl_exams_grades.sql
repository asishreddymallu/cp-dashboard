-- Exams and grades (docs/PLANNER.md): what quizzes and exams need beyond a
-- task, your marks in each course, and past semesters' grades for the CGPA.
-- Access is every Planner table's: signed out nothing, the owner reads
-- through RLS, and only the server's secret key (service_role) writes.

-- Quizzes and exams stay pl_tasks (kind quiz or exam), as quick add makes
-- them: "Prob midsem 24 feb 9am". These are what an exam needs on top.
alter table public.pl_tasks
  -- The mid-sem or the end-sem; null for any other exam.
  add column exam_part text check (exam_part in ('midsem', 'endsem')),
  add column room text check (char_length(room) between 1 and 40),
  add column syllabus text check (char_length(syllabus) between 1 and 2000),
  add constraint pl_tasks_exam_part_on_exams check (exam_part is null or kind = 'exam'),
  add constraint pl_tasks_exam_fields_on_exams
    check ((room is null and syllabus is null) or kind in ('quiz', 'exam'));

-- A mark in a course: a quiz, an exam, an assignment, or anything else that
-- counts, with its share of the course's total.
create table public.pl_marks (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.pl_courses (id) on delete restrict,
  -- The task it scores, when there is one. A mark outlives its task.
  task_id uuid unique references public.pl_tasks (id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  -- Null until it's marked. No upper bound: bonus marks can pass the maximum.
  score numeric(6, 2) check (score >= 0),
  max_score numeric(6, 2) not null check (max_score > 0),
  -- Per cent of the course's total; null until you know it, 0 when it doesn't count.
  weight numeric(5, 2) check (weight between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index pl_marks_course on public.pl_marks (course_id);

-- IITH's letter grades and their points (Academic Handbook 2022, 3.5.4),
-- yours to edit. Null points: the grade isn't counted in the SGPA or CGPA.
create table public.pl_grade_points (
  letter text primary key check (letter ~ '^[A-Z]{1,2}[+-]?$'),
  points numeric(4, 2) check (points between 0 and 10),
  -- The order the page lists them in.
  position smallint not null unique check (position between 1 and 50),
  updated_at timestamptz not null default now()
);

insert into public.pl_grade_points (letter, points, position) values
  ('A+', 10, 1),
  ('A', 10, 2),
  ('A-', 9, 3),
  ('B', 8, 4),
  ('B-', 7, 5),
  ('C', 6, 6),
  ('C-', 5, 7),
  ('D', 4, 8),
  -- A fail counts, at 0, until a pass on the same course replaces it (3.5.5).
  ('F', 0, 9),
  ('FR', 0, 10),
  -- Satisfactory, unsatisfactory, audit and incomplete: not counted.
  ('S', null, 11),
  ('U', null, 12),
  ('AU', null, 13),
  ('I', null, 14);

-- A semester you've finished, or are in: 1 is your first.
create table public.pl_semesters (
  id uuid primary key default gen_random_uuid(),
  number smallint not null unique check (number between 1 and 16),
  -- How you name it: "Jul–Nov 2025".
  label text check (char_length(label) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A course's grade in a semester. A course taken again (same code) counts
-- only its latest grade in the CGPA; each semester's SGPA keeps its own.
create table public.pl_grades (
  id uuid primary key default gen_random_uuid(),
  -- Deleting a semester deletes its grades (the page asks first).
  semester_id uuid not null references public.pl_semesters (id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9]{2,12}$'),
  name text not null check (char_length(name) between 1 and 120),
  credits numeric(3, 1) not null check (credits > 0 and credits <= 20),
  letter text not null references public.pl_grade_points (letter) on update cascade,
  -- An additional course (extra, minor, honours): listed, not in the CGPA.
  additional boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pl_grades_once_a_semester unique (semester_id, code)
);

create index pl_grades_code on public.pl_grades (code);

revoke all on table public.pl_marks, public.pl_grade_points, public.pl_semesters, public.pl_grades
  from anon, authenticated;
grant select on table public.pl_marks, public.pl_grade_points, public.pl_semesters, public.pl_grades
  to authenticated;
grant all on table public.pl_marks, public.pl_grade_points, public.pl_semesters, public.pl_grades
  to service_role;

alter table public.pl_marks enable row level security;
alter table public.pl_grade_points enable row level security;
alter table public.pl_semesters enable row level security;
alter table public.pl_grades enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.pl_marks
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.pl_grade_points
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.pl_semesters
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.pl_grades
  for select to authenticated using ((select private.is_owner()));
