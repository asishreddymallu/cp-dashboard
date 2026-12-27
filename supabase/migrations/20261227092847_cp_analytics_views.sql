-- Milestone 4: the views behind /analytics. They only count: the app turns
-- the counts into rates, so nothing is rounded here. Like the milestone 3
-- views they're security_invoker, so each reads with its caller's rights and
-- RLS keeps every row the owner's. No new tables: they're always current.
--
-- A submission counts as an attempt unless it's a compilation error (which
-- Codeforces doesn't penalise either), was skipped, or is still queued
-- (TESTING: PENDING_VERDICT in lib/codeforces/rows.ts).

-- One row per attempted problem, with its rating and tags: when it was first
-- solved (null if never), and the wrong attempts made before that (0 while
-- it's unsolved). The two views below count from it, so they agree on what
-- an attempt and a solve are.
create view public.cp_problem_attempts
with (security_invoker = on) as
with attempts as (
  select
    platform,
    problem_id,
    verdict,
    submitted_at,
    min(submitted_at) filter (where verdict = 'OK')
      over (partition by platform, problem_id) as solved_at
  from public.cp_submissions
  where verdict not in ('COMPILATION_ERROR', 'SKIPPED', 'TESTING')
),
problems as (
  select
    platform,
    problem_id,
    solved_at,
    count(*) filter (where verdict <> 'OK' and submitted_at < solved_at)::integer
      as wrong_before_solve
  from attempts
  group by platform, problem_id, solved_at
)
select
  problems.platform,
  problems.problem_id,
  p.rating,
  p.tags,
  problems.solved_at,
  problems.wrong_before_solve
from problems
join public.cp_problems p
  on p.platform = problems.platform and p.problem_id = problems.problem_id;

-- One row per tag and 100-point rating band: the problems attempted and
-- solved there, and the wrong attempts made before solving the solved ones.
-- Problems Codeforces hasn't rated yet are left out, and so is the *special
-- tag, which marks joke and unusual-format problems.
create view public.cp_tag_rating_stats
with (security_invoker = on) as
select
  attempted.platform,
  t.tag,
  (attempted.rating / 100) * 100 as rating,
  count(*)::integer as attempted,
  count(attempted.solved_at)::integer as solved,
  sum(attempted.wrong_before_solve)::integer as wrong_before_solve
from public.cp_problem_attempts attempted
cross join lateral unnest(attempted.tags) as t(tag)
where attempted.rating is not null
  and t.tag <> '*special'
group by attempted.platform, t.tag, (attempted.rating / 100) * 100;

-- Distinct problems attempted and solved at each problem rating. rating is
-- null for those not rated yet, so the page can say how many it leaves out.
create view public.cp_solved_by_rating
with (security_invoker = on) as
select
  platform,
  rating,
  count(*)::integer as attempted,
  count(solved_at)::integer as solved
from public.cp_problem_attempts
group by platform, rating;

-- Accepted submissions per India-time calendar day, re-solves included, for
-- the activity heatmap. cp_accepted_days lists the same days once each, for
-- the streak.
create view public.cp_daily_accepted
with (security_invoker = on) as
select
  platform,
  (submitted_at at time zone 'Asia/Kolkata')::date as day,
  count(*)::integer as accepted
from public.cp_submissions
where verdict = 'OK'
group by platform, (submitted_at at time zone 'Asia/Kolkata')::date;

-- Access, as in milestone 3 --------------------------------------------------
-- anon gets nothing; authenticated may select, and RLS on the tables beneath
-- narrows that to the owner; service_role keeps everything.

revoke all on table
  public.cp_problem_attempts, public.cp_tag_rating_stats,
  public.cp_solved_by_rating, public.cp_daily_accepted
from anon, authenticated;

grant select on table
  public.cp_problem_attempts, public.cp_tag_rating_stats,
  public.cp_solved_by_rating, public.cp_daily_accepted
to authenticated;

grant all on table
  public.cp_problem_attempts, public.cp_tag_rating_stats,
  public.cp_solved_by_rating, public.cp_daily_accepted
to service_role;
