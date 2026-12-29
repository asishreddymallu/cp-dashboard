-- Milestone 7: Codeforces contests, live rounds, and a round's problems in the
-- upsolve queue.
--
-- Access is the same as for the earlier tables: anon gets nothing;
-- authenticated gets SELECT, which RLS narrows to the owner; writes come only
-- from the server with the secret key, as service_role.

-- How a round is scored: CF (points per problem), ICPC (problems solved, then
-- penalty) or IOI (partial scores). Null until the next contest sync.
alter table public.cp_contests
  add column kind text check (kind in ('CF', 'ICPC', 'IOI'));

-- A problem's points in a round scored by points (CF rules); null otherwise.
alter table public.cp_problems
  add column points real check (points > 0);

-- When a statement was first captured, and a draft first saved. Unlike
-- captured_at and updated_at, nothing moves them later: saves upsert only the
-- columns they send. A round's problems can't be seen before it starts, so a
-- first capture or draft before the round's end means you opened the problem
-- during it. Rows from before this migration take its time, which is after
-- the end of every round they could belong to.
alter table public.cp_statements
  add column first_captured_at timestamptz not null default now();
alter table public.cp_drafts
  add column created_at timestamptz not null default now();

-- Your place in a round, from "Check my rank" during it or the standings
-- after. rank is null when the standings didn't list you. Each check reads
-- the round's whole standings (Codeforces serves no smaller answer), so
-- checked_at spaces them out.
create table public.cp_contest_results (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  contest_id text not null,
  rank integer check (rank > 0),
  points real,
  penalty integer check (penalty >= 0),
  checked_at timestamptz not null default now(),
  primary key (platform, contest_id)
);

-- Finding a round's contestant submissions, for cp_my_contests.
create index cp_submissions_contest_idx on public.cp_submissions (platform, contest_id)
  where in_contest;

-- Rounds you take part in: registered (as the userscript saw on Codeforces'
-- contests page), or with a submission made as a contestant. end_at is when
-- the round's coding ends.
create view public.cp_my_contests
with (security_invoker = on) as
select
  c.platform,
  c.contest_id,
  c.name,
  c.kind,
  c.phase,
  c.start_at,
  c.start_at + make_interval(secs => c.duration_s) as end_at,
  c.registered,
  took_part.submitted
from public.cp_contests c
cross join lateral (
  select exists (
    select 1 from public.cp_submissions s
    where s.platform = c.platform and s.contest_id = c.contest_id and s.in_contest
  ) as submitted
) took_part
where c.start_at is not null
  and (c.registered is true or took_part.submitted);

-- The upsolve queue, from milestone 6b, with a round's problems joining it:
-- - Practice attempts count at once, as before.
-- - A round's own attempts wait until it's over (phase FINISHED: system tests
--   and hacks done), so the queue doesn't fill up mid-round.
-- - Problems of a finished round you took part in that you opened during it
--   and never submitted join too, as "not submitted".
-- source says which ('practice' or 'contest'); contest_name names the round.
create or replace view public.cp_upsolve_queue
with (security_invoker = on) as
with judged as (
  select s.platform, s.problem_id, s.verdict, s.submitted_at, s.in_contest
  from public.cp_submissions s
  left join public.cp_contests c
    on c.platform = s.platform and c.contest_id = s.contest_id
  where s.verdict not in ('COMPILATION_ERROR', 'SKIPPED', 'TESTING')
    and (not s.in_contest or c.phase is null or c.phase = 'FINISHED')
),
tried as (
  select
    platform,
    problem_id,
    count(*)::integer as wrong_attempts,
    max(submitted_at) as last_attempt_at,
    (array_agg(verdict order by submitted_at desc))[1] as last_verdict,
    bool_or(in_contest) as from_contest
  from judged
  group by platform, problem_id
  having bool_and(verdict <> 'OK')
),
opened as (
  select p.platform, p.problem_id, r.end_at
  from public.cp_my_contests r
  join public.cp_problems p
    on p.platform = r.platform and p.contest_id = r.contest_id
  where r.phase = 'FINISHED'
    and (
      exists (
        select 1 from public.cp_statements st
        where st.platform = p.platform and st.problem_id = p.problem_id and st.first_captured_at < r.end_at
      )
      or exists (
        select 1 from public.cp_drafts d
        where d.platform = p.platform and d.problem_id = p.problem_id and d.created_at < r.end_at
      )
    )
    and not exists (
      select 1 from public.cp_submissions s
      where s.platform = p.platform and s.problem_id = p.problem_id
        and s.verdict not in ('COMPILATION_ERROR', 'SKIPPED', 'TESTING')
    )
),
entries as (
  select platform, problem_id, wrong_attempts, last_verdict, last_attempt_at, from_contest from tried
  union all
  select platform, problem_id, 0, null, end_at, true from opened
)
select
  e.platform,
  e.problem_id,
  p.name,
  p.rating,
  e.wrong_attempts,
  e.last_verdict,
  e.last_attempt_at,
  case when e.from_contest then 'contest' else 'practice' end as source,
  case when e.from_contest then c.name end as contest_name
from entries e
join public.cp_problems p
  on p.platform = e.platform and p.problem_id = e.problem_id
left join public.cp_contests c
  on c.platform = p.platform and c.contest_id = p.contest_id
left join public.cp_upsolve_dismissals d
  on d.platform = e.platform and d.problem_id = e.problem_id
where e.last_attempt_at > now() - interval '60 days'
  and (d.dismissed_at is null or e.last_attempt_at > d.dismissed_at);

-- Access, as in milestone 3 ------------------------------------------------------

revoke all on table public.cp_contest_results, public.cp_my_contests from anon, authenticated;

grant select on table public.cp_contest_results, public.cp_my_contests to authenticated;

grant all on table public.cp_contest_results, public.cp_my_contests to service_role;

alter table public.cp_contest_results enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.cp_contest_results
  for select to authenticated using ((select private.is_owner()));
