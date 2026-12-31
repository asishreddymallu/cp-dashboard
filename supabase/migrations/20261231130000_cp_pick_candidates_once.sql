-- Today's picks read their candidates as the signed-in owner, so row-level
-- security applies. Under it Postgres guessed one row per table and worked
-- the upsolve queue's view out again for every candidate problem: seconds a
-- call, and past Supabase's 8 s statement timeout on the first read of a day.
-- The problems you've solved and those on your upsolve queue are now worked
-- out once, before the candidates are read. Same rows, same order.
create or replace function public.cp_pick_candidates(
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
  with solved as materialized (
    select s.problem_id from public.cp_solved_problems s where s.platform = 'cf'
  ),
  queued as materialized (
    select q.problem_id from public.cp_upsolve_queue q where q.platform = 'cf'
  )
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
    and not exists (select 1 from solved s where s.problem_id = p.problem_id)
    and not exists (select 1 from queued q where q.problem_id = p.problem_id)
    and (
      c.start_at is null
      or c.start_at + make_interval(secs => c.duration_s) <= now() - make_interval(days => p_recent_days)
    )
  -- A fixed order, so the app can read the rows a page at a time (a request returns at most 1,000).
  order by p.problem_id
$fn$;
