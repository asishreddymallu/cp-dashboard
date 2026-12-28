-- Milestone 5: the workspace's tables. Statements captured in the owner's
-- browser, the editor's drafts, and the templates new drafts start from.
--
-- Access is the same as for the milestone 3 tables: anon gets nothing;
-- authenticated gets SELECT, which RLS narrows to the owner; writes come only
-- from the server with the secret key, as service_role.
--
-- Statements and drafts have no foreign key to cp_problems: a problem from a
-- contest that just ended, or from the gym, can be opened before the daily
-- problemset sync has stored it.

-- A Codeforces problem page as the owner's userscript captured it. The server
-- has already cut its sections down to an HTML allowlist, with the math still
-- as TeX; the samples are plain text.
create table public.cp_statements (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  problem_id text not null,          -- e.g. '1985F'
  title text not null check (char_length(title) between 1 and 300),
  time_limit_ms integer check (time_limit_ms > 0),
  memory_limit_mb integer check (memory_limit_mb > 0),
  -- [{ kind, title?, html }] in page order: legend, input, output, note, ...
  sections jsonb not null check (jsonb_typeof(sections) = 'array'),
  -- [{ input, output }]
  samples jsonb not null default '[]'::jsonb check (jsonb_typeof(samples) = 'array'),
  source_url text not null check (source_url like 'https://%'),
  captured_at timestamptz not null default now(),
  -- A statement is a few KB; 512 KB stops a runaway capture.
  check (octet_length(sections::text) + octet_length(samples::text) <= 524288),
  primary key (platform, problem_id)
);

-- The editor's code for a problem, one per language, saved as the owner types.
-- The server sets updated_at on every save.
create table public.cp_drafts (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  problem_id text not null,
  language text not null check (language ~ '^[a-z][a-z0-9]{0,19}$'),  -- 'cpp', 'python'
  -- 64 KB, Codeforces' own limit on a submission's source.
  code text not null check (octet_length(code) <= 65536),
  updated_at timestamptz not null default now(),
  primary key (platform, problem_id, language)
);

-- The code a new draft starts from: one per language, for every platform.
create table public.cp_templates (
  language text primary key check (language ~ '^[a-z][a-z0-9]{0,19}$'),
  code text not null check (octet_length(code) <= 65536),
  updated_at timestamptz not null default now()
);

-- Access, as in milestone 3 ------------------------------------------------------

revoke all on table public.cp_statements, public.cp_drafts, public.cp_templates
from anon, authenticated;

grant select on table public.cp_statements, public.cp_drafts, public.cp_templates
to authenticated;

grant all on table public.cp_statements, public.cp_drafts, public.cp_templates
to service_role;

alter table public.cp_statements enable row level security;
alter table public.cp_drafts enable row level security;
alter table public.cp_templates enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.cp_statements
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_drafts
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_templates
  for select to authenticated using ((select private.is_owner()));
