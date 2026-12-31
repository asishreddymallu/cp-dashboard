-- Milestone 8: the problem browser and Today's daily picks.
--
-- Access is the same as for the earlier objects: anon gets nothing;
-- authenticated gets SELECT or EXECUTE, which RLS on the tables beneath
-- narrows to the owner (every view and function is security invoker); writes
-- come only from the server with the secret key, as service_role.

-- Which kind of round a contest is, from its name: Div. 1 to 4 (div1..div4),
-- Div. 1 + Div. 2 together (div12), Educational, Global, or anything else
-- (ICPC mirrors, Kotlin Heroes, Good Bye, Hello...). Codeforces' API has no
-- such field. A problem with no contest row is 'other'.
create function public.cp_round_type(contest_name text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $fn$
  select case
    when contest_name is null then 'other'
    when contest_name ~ '^Educational Codeforces Round' then 'edu'
    when contest_name ~ 'Global Round' then 'global'
    when contest_name ~ 'Div\. ?1 ?\+ ?Div\. ?2' then 'div12'
    when contest_name ~ 'Div\. ?[1-4]' then 'div' || (regexp_match(contest_name, 'Div\. ?([1-4])'))[1]
    else 'other'
  end
$fn$;

-- The problem browser: the problemset, filtered, sorted and cut to one page,
-- with your status on each problem and the number of problems that match (on
-- every row, so one request gives both). Only contest problems (the
-- workspace can open those). Parameters, not strings, so typed text can't
-- change the query. A parameter that is null doesn't filter.
--   p_match   'all' needs every tag, anything else any of them
--   p_status  unsolved (tried or untried), tried, untried or solved
--   p_round   a cp_round_type value
--   p_id_prefix, p_name_part   an id starting with it, or a name holding it
--   p_sort    rating, newest (by contest) or solved (by everyone's solves)
create function public.cp_browse_problems(
  p_min integer,
  p_max integer,
  p_tags text[],
  p_match text,
  p_status text,
  p_round text,
  p_id_prefix text,
  p_name_part text,
  p_sort text,
  p_desc boolean,
  p_limit integer,
  p_offset integer
)
returns table (
  problem_id text,
  contest_id text,
  problem_index text,
  name text,
  rating integer,
  tags text[],
  solved_count integer,
  status text,
  wrong_before_solve integer,
  round_type text,
  total bigint
)
language sql
stable
security invoker
set search_path = ''
as $fn$
  with base as (
    select
      p.problem_id as pid,
      p.contest_id as cid,
      p.problem_index as pidx,
      p.name as pname,
      p.rating as prating,
      p.tags as ptags,
      p.solved_count as psolved,
      public.cp_round_type(c.name) as rtype,
      case
        when a.solved_at is not null then 'solved'
        when a.problem_id is not null then 'tried'
        else 'untried'
      end as pstatus,
      a.wrong_before_solve as pwrong,
      case when p.contest_id ~ '^[0-9]+$' then p.contest_id::integer end as cnum
    from public.cp_problems p
    left join public.cp_contests c
      on c.platform = p.platform and c.contest_id = p.contest_id
    left join public.cp_problem_attempts a
      on a.platform = p.platform and a.problem_id = p.problem_id
    where p.platform = 'cf'
      and p.problem_id ~ '^[0-9]{1,6}[A-Z][A-Z0-9]{0,3}$'
  )
  select
    b.pid, b.cid, b.pidx, b.pname, b.prating, b.ptags, b.psolved, b.pstatus, b.pwrong, b.rtype,
    count(*) over () as total
  from base b
  where (p_min is null or b.prating >= p_min)
    and (p_max is null or b.prating <= p_max)
    and (
      coalesce(cardinality(p_tags), 0) = 0
      or case when p_match = 'all' then b.ptags @> p_tags else b.ptags && p_tags end
    )
    and (
      p_status is null
      or (p_status = 'unsolved' and b.pstatus <> 'solved')
      or b.pstatus = p_status
    )
    and (p_round is null or b.rtype = p_round)
    and (
      (p_id_prefix is null and p_name_part is null)
      or (
        p_id_prefix is not null
        and b.pid ilike replace(replace(replace(p_id_prefix, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      )
      or (
        p_name_part is not null
        and b.pname ilike '%' || replace(replace(replace(p_name_part, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      )
    )
  order by
    case when p_sort = 'rating' and not coalesce(p_desc, false) then b.prating end asc nulls last,
    case when p_sort = 'rating' and coalesce(p_desc, false) then b.prating end desc nulls last,
    case when p_sort = 'solved' and not coalesce(p_desc, false) then b.psolved end asc nulls last,
    case when p_sort = 'solved' and coalesce(p_desc, false) then b.psolved end desc nulls last,
    case when p_sort = 'newest' and not coalesce(p_desc, false) then b.cnum end asc nulls last,
    case when p_sort = 'newest' and coalesce(p_desc, false) then b.cnum end desc nulls last,
    b.psolved desc nulls last, b.cnum desc nulls last, b.pidx, b.pid
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

-- The tags the browser offers, with how many problems carry each.
create view public.cp_problem_tag_counts
with (security_invoker = on) as
select p.platform, t.tag, count(*)::integer as problems
from public.cp_problems p
cross join lateral unnest(p.tags) as t(tag)
where p.problem_id ~ '^[0-9]{1,6}[A-Z][A-Z0-9]{0,3}$'
group by p.platform, t.tag;

-- When you last attempted a problem with each tag, counting attempts as
-- cp_problem_attempts does (not compile errors, skipped runs or runs still
-- being judged). The picks use it to find tags you haven't practised lately.
create view public.cp_tag_practice
with (security_invoker = on) as
select s.platform, t.tag, max(s.submitted_at) as last_attempted_at
from public.cp_submissions s
join public.cp_problems p
  on p.platform = s.platform and p.problem_id = s.problem_id
cross join lateral unnest(p.tags) as t(tag)
where s.verdict not in ('COMPILATION_ERROR', 'SKIPPED', 'TESTING')
  and t.tag <> '*special'
group by s.platform, t.tag;

-- The problems Today's picks may draw from: rated, tagged (and not *special),
-- in a rating range, solved by at least p_min_solved people, from a round that
-- ended at least p_recent_days ago (a recent round may be one you still want
-- to take as a virtual contest), that you haven't solved and that isn't on
-- your upsolve queue. The app ranks them.
create function public.cp_pick_candidates(
  p_min integer,
  p_max integer,
  p_min_solved integer,
  p_recent_days integer
)
returns table (
  problem_id text,
  name text,
  rating integer,
  tags text[],
  solved_count integer
)
language sql
stable
security invoker
set search_path = ''
as $fn$
  select p.problem_id, p.name, p.rating, p.tags, p.solved_count
  from public.cp_problems p
  left join public.cp_contests c
    on c.platform = p.platform and c.contest_id = p.contest_id
  where p.platform = 'cf'
    and p.problem_id ~ '^[0-9]{1,6}[A-Z][A-Z0-9]{0,3}$'
    and p.rating between p_min and p_max
    and coalesce(p.solved_count, 0) >= p_min_solved
    and cardinality(p.tags) > 0
    and not ('*special' = any (p.tags))
    and not exists (
      select 1 from public.cp_solved_problems s
      where s.platform = p.platform and s.problem_id = p.problem_id
    )
    and not exists (
      select 1 from public.cp_upsolve_queue q
      where q.platform = p.platform and q.problem_id = p.problem_id
    )
    and (
      c.start_at is null
      or c.start_at + make_interval(secs => c.duration_s) <= now() - make_interval(days => p_recent_days)
    )
  -- A fixed order, so the app can read the rows a page at a time (a request returns at most 1,000).
  order by p.problem_id
$fn$;

-- Today's picks. One row per offer: a slot's first offer is attempt 1; a Skip
-- marks it skipped and adds attempt 2 for the same slot with the next best
-- problem; Not today marks the slot's latest offer not_today (no replacement,
-- and the problem may come back tomorrow). The slot's latest attempt is the
-- current one. Keyed by attempt so that two requests creating the same day,
-- or skipping the same pick, can't both win. day is the India-time date.
create table public.cp_daily_picks (
  platform text not null default 'cf' check (platform in ('cf', 'lc', 'ac')),
  day date not null,
  slot smallint not null check (slot between 1 and 4),
  attempt smallint not null default 1 check (attempt >= 1),
  problem_id text not null,
  -- weak: aimed at a tag you solve least; stretch: a tag you haven't practised lately, a level up
  kind text not null check (kind in ('weak', 'stretch')),
  tag text not null,
  -- The one line shown on the card, as worked out when it was picked.
  reason text not null check (char_length(reason) <= 200),
  state text not null default 'shown' check (state in ('shown', 'skipped', 'not_today')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, day, slot, attempt)
);

-- Access, as in milestone 3 ------------------------------------------------------

revoke all on table public.cp_daily_picks from anon, authenticated;
grant select on table public.cp_daily_picks to authenticated;
grant all on table public.cp_daily_picks to service_role;

revoke all on table public.cp_problem_tag_counts, public.cp_tag_practice from anon, authenticated;
grant select on table public.cp_problem_tag_counts, public.cp_tag_practice to authenticated;
grant all on table public.cp_problem_tag_counts, public.cp_tag_practice to service_role;

revoke all on function public.cp_round_type(text) from public, anon;
grant execute on function public.cp_round_type(text) to authenticated, service_role;

revoke all on function public.cp_browse_problems(
  integer, integer, text[], text, text, text, text, text, text, boolean, integer, integer
) from public, anon;
grant execute on function public.cp_browse_problems(
  integer, integer, text[], text, text, text, text, text, text, boolean, integer, integer
) to authenticated, service_role;

revoke all on function public.cp_pick_candidates(integer, integer, integer, integer) from public, anon;
grant execute on function public.cp_pick_candidates(integer, integer, integer, integer)
to authenticated, service_role;

alter table public.cp_daily_picks enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.cp_daily_picks
  for select to authenticated using ((select private.is_owner()));
