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

-- When you first opened the round's contest view while it ran: that counts as
-- taking part, like registering or submitting. Only the server sets it (the
-- contest view's poll); the contest sync never sends it, so it stays.
alter table public.cp_contests
  add column followed_at timestamptz;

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

-- A round's standings as the contest view shows them: your line and your
-- Codeforces friends' lines, cut from the round's whole standings. Codeforces
-- serves a regular round's standings only whole (no handle filter): 7 MB for
-- a Div. 3, several times that for a Div. 2. So they're fetched at most once
-- every 5 minutes per round, shared by every open tab; fetching_until is a
-- short lease, so two requests never fetch at once, and after a failed fetch
-- it holds the next one off for the 5 minutes too. phase is the round's phase
-- at the fetch: FINISHED means the table is final.
create table public.cp_contest_standings (
  platform text not null check (platform in ('cf', 'lc', 'ac')),
  contest_id text not null,
  phase text,
  -- [{ index, name, points }]
  problems jsonb not null default '[]'::jsonb check (jsonb_typeof(problems) = 'array'),
  -- [{ handles, rank, points, penalty, yours, results: [{ points, rejected, preliminary, time }] }]
  rows jsonb not null default '[]'::jsonb check (jsonb_typeof(rows) = 'array'),
  fetched_at timestamptz,
  fetching_until timestamptz,
  last_error text check (char_length(last_error) <= 300),
  primary key (platform, contest_id)
);

-- Your Codeforces friends, with their ratings for the rank colours: from
-- user.friends with your API key, or CF_FRIEND_HANDLES when there's none.
-- Read again once a day. friends: [{ handle, rating }], rating null when unrated.
create table public.cp_friend_lists (
  platform text primary key check (platform in ('cf', 'lc', 'ac')),
  source text not null check (source in ('api', 'env')),
  friends jsonb not null default '[]'::jsonb check (jsonb_typeof(friends) = 'array'),
  fetched_at timestamptz not null default now()
);

-- Codeforces allows one API request every 2 s from a client. The sync, the
-- verdict watch and the standings fetch run in separate functions, so they
-- share this slot: each takes the next free moment before calling, and waits
-- for it. Only the server (service_role) may take one.
create table private.cp_api_gate (
  platform text primary key,
  next_at timestamptz not null
);
revoke all on table private.cp_api_gate from public;

create function public.cp_take_api_slot(p_platform text, p_gap_ms integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  slot timestamptz;
begin
  insert into private.cp_api_gate (platform, next_at)
  values (p_platform, clock_timestamp())
  on conflict (platform) do nothing;
  -- The row lock makes concurrent callers queue: each gets its own slot.
  update private.cp_api_gate
  set next_at = greatest(next_at, clock_timestamp()) + make_interval(secs => p_gap_ms / 1000.0)
  where platform = p_platform
  returning next_at - make_interval(secs => p_gap_ms / 1000.0) into slot;
  return slot;
end;
$fn$;
revoke all on function public.cp_take_api_slot(text, integer) from public, anon, authenticated;
grant execute on function public.cp_take_api_slot(text, integer) to service_role;

-- Finding a round's contestant submissions, for cp_my_contests.
create index cp_submissions_contest_idx on public.cp_submissions (platform, contest_id)
  where in_contest;

-- Rounds you take part in: registered (as the userscript saw on Codeforces'
-- contests page), with a submission made as a contestant, or followed in the
-- contest view while it ran. end_at is when the round's coding ends.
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
  and (c.registered is true or took_part.submitted or c.followed_at is not null);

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

revoke all on table public.cp_contest_standings, public.cp_friend_lists, public.cp_my_contests
from anon, authenticated;

grant select on table public.cp_contest_standings, public.cp_friend_lists, public.cp_my_contests
to authenticated;

grant all on table public.cp_contest_standings, public.cp_friend_lists, public.cp_my_contests
to service_role;

alter table public.cp_contest_standings enable row level security;
alter table public.cp_friend_lists enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.cp_contest_standings
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.cp_friend_lists
  for select to authenticated using ((select private.is_owner()));
