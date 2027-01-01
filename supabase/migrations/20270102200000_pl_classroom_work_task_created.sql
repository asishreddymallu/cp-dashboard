-- The Classroom import remembers when it made a task. A task deleted for good
-- later leaves task_id null (on delete set null), like coursework waiting for
-- a course; this tells them apart, so the import never makes it again.
alter table public.pl_classroom_work add column task_created_at timestamptz;
