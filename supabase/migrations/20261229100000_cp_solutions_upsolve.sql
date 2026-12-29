-- Milestone 6b: accepted code saved to GitHub, and the upsolve queue.
--
-- Access is the same as for the earlier tables: anon gets nothing;
-- authenticated gets SELECT, which RLS narrows to the owner; writes come only
-- from the server with the secret key, as service_role.

-- A live round judges on pretests first: Codeforces' OK then means "pretests
-- passed", and the full tests can still fail it. The sync re-reads the newest
-- 100 submissions every run, so this clears once the system tests are done.
alter table public.cp_submissions
  add column judged_on_pretests boolean not null default false;

-- The code of a submission made from the workspace, and the commit that
-- saved it to the solutions repo on GitHub. The row is written as soon as the
-- page has a submission id for the code, with status 'pending', before the
-- verdict need be in cp_submissions (so there's no foreign key to it): the
-- commit checks the submission, and waits for it. The commit follows at
-- once, or on a later sync when GitHub failed, the token is missing, or the
-- verdict isn't in or is still on pretests. claimed_until is a short lease,
-- so two tabs or a tab and the sync never commit the same submission at once.
create table public.cp_solutions (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  submission_id bigint not null,
  problem_id text not null,
  language text not null check (language ~ '^[a-z][a-z0-9]{0,19}$'),  -- 'cpp', 'python'
  -- The code as the workspace sent it at the press of Submit. 64 KB is
  -- Codeforces' own limit on a submission's source.
  code text not null check (octet_length(code) between 1 and 65536),
  status text not null default 'pending' check (status in ('pending', 'committed', 'skipped')),
  -- Plain folders and names only: no "." or ".." parts, nothing outside the repo.
  github_path text check (github_path ~ '^[A-Za-z0-9._/-]{1,200}$' and github_path !~ '(^|/)\.{1,2}(/|$)'),
  commit_sha text check (commit_sha ~ '^[0-9a-f]{40}$'),
  commit_url text check (commit_url like 'https://github.com/%'),
  -- Why the last try didn't commit (pending), or why it never will (skipped).
  last_error text check (char_length(last_error) <= 300),
  -- Tries so far, waits included: the sync takes the least-tried first.
  attempts integer not null default 0 check (attempts >= 0),
  claimed_until timestamptz,
  created_at timestamptz not null default now(),
  committed_at timestamptz,
  primary key (platform, submission_id),
  -- A committed row says where it went, and no other row claims a commit.
  check (
    (status = 'committed') = (commit_sha is not null)
    and (commit_sha is null) = (commit_url is null)
    and (commit_sha is null) = (committed_at is null)
    and (commit_sha is null or github_path is not null)
  )
);

-- The sync's retry reads the pending rows, least-tried then oldest first; the
-- workspace lists a problem's.
create index cp_solutions_pending_idx on public.cp_solutions (platform, attempts, created_at)
  where status = 'pending';
create index cp_solutions_problem_idx on public.cp_solutions (platform, problem_id);

-- Problems taken off the upsolve queue by hand. A wrong attempt made after
-- dismissed_at puts the problem back.
create table public.cp_upsolve_dismissals (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  problem_id text not null,
  dismissed_at timestamptz not null default now(),
  primary key (platform, problem_id)
);

-- The upsolve queue: problems tried and not solved, newest attempt first.
-- Tried means at least one judged submission; compile errors, skipped and
-- still-testing ones don't count, as in cp_problem_attempts. A problem leaves
-- once it has an Accepted, once its last attempt is 60 days old, or when it's
-- dismissed (until the next wrong attempt).
create view public.cp_upsolve_queue
with (security_invoker = on) as
with judged as (
  select platform, problem_id, verdict, submitted_at
  from public.cp_submissions
  where verdict not in ('COMPILATION_ERROR', 'SKIPPED', 'TESTING')
),
unsolved as (
  select
    platform,
    problem_id,
    count(*)::integer as wrong_attempts,
    max(submitted_at) as last_attempt_at,
    (array_agg(verdict order by submitted_at desc))[1] as last_verdict
  from judged
  group by platform, problem_id
  having bool_and(verdict <> 'OK')
)
select
  unsolved.platform,
  unsolved.problem_id,
  p.name,
  p.rating,
  unsolved.wrong_attempts,
  unsolved.last_verdict,
  unsolved.last_attempt_at
from unsolved
join public.cp_problems p
  on p.platform = unsolved.platform and p.problem_id = unsolved.problem_id
left join public.cp_upsolve_dismissals d
  on d.platform = unsolved.platform and d.problem_id = unsolved.problem_id
where unsolved.last_attempt_at > now() - interval '60 days'
  and (d.dismissed_at is null or unsolved.last_attempt_at > d.dismissed_at);

-- Access, as in milestone 3 ------------------------------------------------------

revoke all on table public.cp_solutions, public.cp_upsolve_dismissals, public.cp_upsolve_queue
from anon, authenticated;

grant select on table public.cp_solutions, public.cp_upsolve_dismissals, public.cp_upsolve_queue
to authenticated;

grant all on table public.cp_solutions, public.cp_upsolve_dismissals, public.cp_upsolve_queue
to service_role;

alter table public.cp_solutions enable row level security;
alter table public.cp_upsolve_dismissals enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.cp_solutions
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_upsolve_dismissals
  for select to authenticated using ((select private.is_owner()));
