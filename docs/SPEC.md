# Kernel project spec

Dec 24, 2026 · @Mallu Asish Reddy

## Vision

**Kernel** is one personal site for the things I run through college. Its first module, **Practice**, is the single place to go for competitive programming practice: you open it, it tells you what to solve and why, you solve it in its own editor, and every result feeds back into the analytics without any manual tracking. The **Planner** (timetable, deadlines and a daily plan) comes next, with its own spec: [docs/PLANNER.md](PLANNER.md); then **Fitness and Food** ([docs/FITNESS-FOOD.md](FITNESS-FOOD.md)) and **Money** (spending, the family loan, and investments: NSE stocks and ETFs, valued at prices fetched on a schedule: [docs/MONEY.md](MONEY.md)). Kernel was called CP Dashboard until 31 Dec 2026; this spec covers Practice.

Guiding principles:

- **Zero bookkeeping.** Upsolve lists, solved status, weak topics and GitHub commits all happen automatically.
- **Codeforces first.** Codeforces has the richest data (problem ratings and tags), so the smart features are built there first; LeetCode and AtCoder plug in as extra sources.
- **Personal tool.** Single user (Asish), so no sign-up flow, no multi-tenant complexity, free-tier hosting.
- **Within the rules.** No CAPTCHA bypassing and no automated logins that break platform terms; where a platform blocks automation, the site does everything up to the final click.
- **Fast to open, calm to look at.** Dark, keyboard-friendly, no clutter.

## Platforms

Three platforms: Codeforces (primary), LeetCode and AtCoder. CodeChef is out for now. Submitting works differently on each because Codeforces sits behind Cloudflare checks and AtCoder uses CAPTCHA on login and on most submissions.

| Platform | Data source | Submit from the site | Register from the site | Analytics depth |
| --- | --- | --- | --- | --- |
| Codeforces | Official API (no login needed for reads) | One-click handoff: code copied, submit page opened, verdict tracked back automatically | One-click handoff to the registration page | Full: rating, tags, problem ratings, upsolve, recommendations |
| LeetCode | Unofficial GraphQL endpoint; full history needs your session cookie | Direct from the server with your session cookie (to confirm in a test) | Handoff | Medium: solved counts, difficulty, contest rating, heatmap |
| AtCoder | AtCoder Problems API (submissions + difficulty estimates) | One-click handoff (you solve any CAPTCHA yourself) | Handoff | Full, added after Codeforces |

Credentials rule: no platform passwords are stored anywhere. The only secrets are the LeetCode session cookie and the GitHub token, kept as server-side environment variables, never in the browser.

## Architecture and stack

One Next.js app on Vercel does everything: the pages you use and the server routes that talk to the platforms, Supabase and GitHub. All free tiers, one codebase, one deploy.

*Diagram: Firefox talks only to your app; the app talks to every platform (architecture · app, database, platforms)*

+ Next.js app on Vercel
  + Pages · Today, workspace, analytics
  + API routes · sync, run tests, submit, commit
+ Firefox (you) · the one site you open
+ Platform submit page · new tab; you click Submit
+ Supabase · Postgres tables + analytics views · pg\_cron runs syncs on a schedule
+ Codeforces API · reads, verdicts
+ LeetCode GraphQL · reads + direct submit
+ AtCoder Problems API · submissions, difficulty
+ Vercel Sandbox · runs sample tests
+ GitHub repo · accepted solutions
+ Firefox (you) → Pages
+ Firefox (you) ⇢ Platform submit page: handoff submit
+ Firefox (you) → API routes: the capture userscript sends each Codeforces problem you open
+ API routes → Supabase: read / write
+ API routes → Codeforces API, LeetCode GraphQL, AtCoder Problems API, Vercel Sandbox, GitHub repo

Verdicts for handoff submissions come back through the Codeforces and AtCoder Problems APIs, so the loop closes without the site ever holding a platform password.

| Layer | Choice | Why |
| --- | --- | --- |
| App + server routes | Next.js (App Router, TypeScript) on Vercel | Pages and backend in one repo; Vercel deploys on every push |
| Styling | Tailwind CSS with tokens from `DESIGN.md` | Fast to build, easy to keep consistent |
| Code editor | CodeMirror 6 | Light and fast in Firefox, themeable to the Codeforces look, has a Vim mode |
| Database + login | Supabase Postgres + Supabase Auth (GitHub login, only your account allowed) | Real SQL for analytics, row-level security |
| Scheduled sync | Supabase pg\_cron + pg\_net, calling the app’s sync route | Every 10 minutes; Vercel’s free cron is too infrequent, and the sync code stays in the one Next.js app |
| Sample test runs | Vercel Sandbox: a microVM in `bom1` started from a snapshot with g++ and Python 3 | Vercel functions can’t compile C++. The public Judge0 was down in milestone 1 and its free API tier allows 50 runs a day; Sandbox’s Hobby allowance (5 CPU-hours and 5,000 sandboxes a month) covers daily practice, at about 5 s a run |
| Problem statements | A Violentmonkey userscript in your browser, posting each Codeforces problem you open to the app | Codeforces answers this server with a Cloudflare challenge (milestone 1); your browser already has the page |
| Solution storage | A private GitHub repo `cp-solutions` via the contents API, with a fine-grained token for that repo only (Contents: read and write) | One file per problem and language, committed automatically; private, because publishing code during a live round breaks Codeforces' rules |
| Dates in typed text (Planner) | chrono-node, approved 31 Dec 2026 and installed with the Planner, not before | Reads "fri 11:59pm" or "next tue 9am" in the Planner's quick add: a widely used parser, so the Planner doesn't grow its own |
| Excel downloads (Money) | fflate 0.8.4, approved 1 Jan 2027: MIT, no dependencies of its own | Zips the .xlsx that Money writes itself (`lib/money/xlsx.ts`); SheetJS's npm package is stuck on an old release with known advisories, and exceljs and write-excel-file bring many packages with them |
| Charts | Recharts for the rating line and the solved-by-rating bars; HTML tables for the tag grid and the activity heatmap | Recharts is composable React SVG, so the rank bands, ticks and tooltips are ours, in the design tokens’ colours; it loads on /analytics only (about 136 KB gzipped). Tables give the grid and heatmap keyboard and screen-reader access and their own phone layouts |

## Version 1 features

Version 1 is Codeforces end to end: it should already replace opening codeforces.com for daily practice.

1. **Home (“Today”)**
   - Running and upcoming Codeforces rounds, with countdowns and a Register button (milestone 7). AtCoder and LeetCode contests come in version 2.
   - Upsolve queue: every problem tried and not solved in the last 60 days, newest attempt first, with a rating chip, the wrong attempts and Solve; an Accepted clears it, and Dismiss takes it off (with Undo) until the next wrong attempt. Seven show, the rest behind Show all (milestone 6b). From milestone 7, a round's own attempts wait until its system tests are done, and problems you opened in one of your rounds and never submitted join it too, as "not submitted", with the round's name.
   - Four picks for the day (milestone 8): three on the tags you solve least, at your rating rounded up to 100 and 100 above, and one stretch pick 200 to 300 above on a tag you haven't practised lately. Each says why, can be skipped (and replaced) or hidden for today, and is marked done when you solve it.
   - Current rating, streak and problems solved this week.
2. **Problem workspace**
   - Statement on the left, editor on the right, sample tests underneath, like the Codeforces layout. The statement comes from your own browser: a userscript sends each Codeforces problem page you open.
   - Editor: C++ default (Python 3 too), your template preloaded, Codeforces-style look, Vim keys optional, draft autosaved.
   - Run on samples and on custom input before submitting.
   - Submit button: copies code, opens the submit page with the problem selected, then tracks the verdict.
3. **Verdict tracking**
   - Polls the Codeforces API after each submit and shows the verdict, time and memory in the workspace.
   - On Accepted: counts the problem as solved at once (milestone 6), then commits the code Submit sent to GitHub and the problem leaves the upsolve queue (milestone 6b). An Accepted on pretests waits for the system tests; Accepted submissions made on Codeforces itself have no code here, so they're skipped.
4. **Analytics (Codeforces)**
   - Rating history graph.
   - Tag by rating-band grid: solve rate and average wrong attempts per cell, weakest cells highlighted.
   - Solved-by-rating histogram and a daily activity heatmap.
5. **Live contest mode** (milestone 7, Codeforces)
   - During a round you're in, Today's banner becomes a live panel, and the contest view (`/contests/<id>`) has the time left, the problems with their points, your status per problem, and your and your Codeforces friends' standings, refreshed every 5 minutes.
   - After the round, the Last round card on Today keeps the final friends table for 3 days, with your rank, what you solved and the rating change. Problems you tried or opened and didn't solve go into the upsolve queue once the system tests are done.
6. **Problem browser** (milestone 8)
   - The whole Codeforces problemset at /problems, 50 problems a page: filter by rating, tags (any or all), your status (unsolved, tried, not tried, solved), the round's type (Div. 1 to 4, Div. 1 + 2, Educational, Global, other) and a search by id or name; sort by rating, newest round or most solved; open any problem in the workspace. Filters live in the URL, so a view is a bookmark. With none in the URL it opens on your level: unsolved problems from your rating −100 to +300.

## Later versions

| Version | Adds |
| --- | --- |
| 2 | AtCoder sync and analytics; LeetCode sync, direct LeetCode submit; AtCoder and LeetCode contests on the calendar and in live contest mode; one combined activity heatmap |
| 3 | Post-contest report (rating change, minutes per problem, what to upsolve); spaced-repetition revision list for problems you struggled with; notes per problem |
| 4 | Virtual contests with a performance estimate; topic ladders (e.g. 30 DP problems 1400 to 1900); weekly review email or page |
| Optional | Tiny Firefox add-on as plumbing for true one-click Codeforces submit and register; friends and rivals comparison; a friends list you edit in the app's settings, replacing `CF_FRIEND_HANDLES` |

Send more feature ideas any time: each one gets slotted into a version here before it’s built.

## Solve, submit and live contests

Every problem follows one loop inside the workspace; the only step outside the site is the final Submit click on Codeforces and AtCoder.

*Diagram: Every submit ends in a verdict on your dashboard; Accepted code goes to GitHub (solve and submit loop · 2 checks)*

+ Pick a problem
+ Write code
+ Run samples
+ Samples pass?
+ Submit · LeetCode: sent by server · CF, AtCoder: handoff tab
+ Verdict polled
+ Accepted?
+ Commit to GitHub (highlighted) · upsolve queue cleared
+ Pick a problem → Write code
+ Write code → Run samples
+ Run samples → Samples pass?
+ Samples pass? → Write code: no: back to the editor
+ Samples pass? → Submit: yes
+ Submit → Verdict polled
+ Verdict polled → Accepted?
+ Accepted? → Commit to GitHub: yes
+ Accepted? → Write code: no: fix and resubmit

A wrong verdict keeps you in the workspace with the verdict, failing test number (when the platform reports it) and your code side by side.

**Live contest mode**

Milestone 7 builds it for Codeforces; AtCoder and LeetCode follow in version 2.

- **Before.** A banner on Today shows the next round within a day, with a countdown; Register on Codeforces opens its registration page in one click. Once the userscript has seen you registered on codeforces.com/contests, the banner says so.
- **During.** "In the round" means registered, a contestant submission to it, or its contest view opened while it runs. Today's banner becomes a live panel (rank, time left, each problem's status), and the contest view lists the problems with points and your status (solved, pretests passed, tried, testing), each opening the workspace, whose heading shows the time left. Below them, your and your friends' standings, as Codeforces' "show friends" view shows them.
- **After.** The Last round card on Today (for 3 days) and the contest view keep the final friends table, your rank, what you solved and the rating change once it's published. Problems you tried, or opened and never submitted, join the upsolve queue when the system tests are done. From version 3, a post-contest report is generated.

## Data model

Fifteen Supabase (Postgres) tables cover version 1: fourteen `cp_` tables, which leave room for the other platforms (every row carries a `platform` column, `cf`, `lc` or `ac`, except a template's: it serves them all), and `app_owner`.

Other modules share this database, so this dashboard’s tables and views start with `cp_`: the Planner's with `pl_` (`docs/PLANNER.md`), Fitness's with `ft_` and Food's with `fd_` (`docs/FITNESS-FOOD.md`), and Money's with `mn_` (`docs/MONEY.md`). The owner table `app_owner` and the check `private.is_owner()` serve every module, so they have no prefix.

| Table | Holds | Key columns |
| --- | --- | --- |
| `cp_accounts` | Your handle per platform, and what it was before a rename | platform, handle, previous\_handles, last\_synced\_at, sync\_lease\_until |
| `cp_problems` | Problem catalogue, synced from each platform | platform, problem\_id, contest\_id, problem\_index, name, rating, points, tags\[\], solved\_count, url |
| `cp_submissions` | Every submission, synced plus ones made from the site | platform, submission\_id, problem\_id, contest\_id, verdict, time\_ms, memory\_kb, language, submitted\_at, in\_contest, participant\_type, passed\_test\_count |
| `cp_contests` | Upcoming, live and past contests | platform, contest\_id, name, kind (CF, ICPC or IOI rules), phase, start\_at, duration\_s, registered, followed\_at |
| `cp_rating_changes` | Rating history, one row per rated contest | platform, contest\_id, contest\_name, rank, old\_rating, new\_rating, rated\_at |
| `cp_upsolve_dismissals` | Problems taken off the upsolve queue by hand; the queue itself is the view `cp_upsolve_queue`, computed from the submissions | platform, problem\_id, dismissed\_at |
| `cp_statements` | Problem statements, as your browser captured them | platform, problem\_id, title, time\_limit\_ms, memory\_limit\_mb, sections, samples, source\_url, captured\_at, first\_captured\_at |
| `cp_drafts` | Editor code per problem and language, autosaved | platform, problem\_id, language, code, created\_at, updated\_at |
| `cp_templates` | The code a new draft starts from, per language | language, code, updated\_at |
| `cp_solutions` | Accepted code sent from the workspace, and the commit that saved it to GitHub | platform, submission\_id, problem\_id, language, code, status (pending, committed, skipped), github\_path, commit\_sha, commit\_url, last\_error, claimed\_until |
| `cp_contest_standings` | A round's standings, cut to your line and your friends', read at most every 5 minutes | platform, contest\_id, phase, problems, rows, fetched\_at, fetching\_until, last\_error |
| `cp_friend_lists` | Your Codeforces friends with their ratings, read once a day | platform, source (api or env), friends, fetched\_at |
| `cp_daily_picks` | Today's picks: one row per problem offered in a slot on an India-time day | platform, day, slot, attempt, problem\_id, kind (weak or stretch), tag, reason, state (shown, skipped or not\_today) |
| `cp_sync_state` | Cursor and status per platform and part (submissions, rating, contests, problemset), so syncs fetch only new data | platform, resource, cursor, last\_run\_at, last\_success\_at, last\_error |
| `app_owner` | The owner’s Supabase user id: one row, written by the server from `OWNER_USER_ID` | singleton, user\_id |

Row-level security is on for every table:
- Only the owner can read the `cp_` tables, which `private.is_owner()` checks. No signed-in user can read `app_owner`, the owner included: only that check and the server do.
- Only the server writes, using the Supabase secret key.

Codeforces' API can't tell whether you registered for a round, so the userscript reads it from codeforces.com/contests (milestone 7). `cp_contests.registered` stays empty until you open that page signed in.

Milestone 7 added the contest pieces:
- `cp_contest_standings` and `cp_friend_lists`, read-only for the owner like the rest; the server writes them.
- `cp_my_contests`: the rounds you're in, with their end: registered, with a contestant submission, or followed (`cp_contests.followed_at`, set by the contest view's first poll while the round runs).
- `cp_upsolve_queue` gained a `source` (`contest` or `practice`) and the round's name. A round's attempts wait until its phase is `FINISHED`, and a problem of a finished round you were in joins as "not submitted" when its statement was captured or its draft started before the round's end. `cp_statements.first_captured_at` and `cp_drafts.created_at` record those first times and are never written over.
- `public.cp_take_api_slot(platform, gap_ms)`, for the server only: one shared slot over `private.cp_api_gate`, so the sync, the verdict watch and the contest view keep Codeforces' 1 request per 2 seconds between them.

Milestone 8 added the browser's and the picks' pieces:
- `public.cp_browse_problems(...)`: a function, not a view, that filters, sorts and pages the problemset and gives the match count on every row, so one request gets a page and the total. It takes parameters only, so typed search text can't change the query. Contest problems only (ids the workspace can open). `public.cp_round_type(name)` reads a round's type from its name; `cp_problem_tag_counts` lists the tags the form offers.
- `cp_tag_practice`: when you last attempted a problem with each tag. `public.cp_pick_candidates(...)`: the problems the picks may draw from (rated, tagged, not `*special`, solved by enough people, not solved by you, not on your upsolve queue, from a round that ended at least 30 days ago).
- `cp_daily_picks`: see the table above. A slot's latest `attempt` is its current offer. The key is (platform, day, slot, attempt), so two requests making the same day, or skipping the same pick, can't both win.

Milestone 5 added `cp_statements`, `cp_drafts` and `cp_templates`:
- None of them refers to `cp_problems`, so you can open a problem before a sync brings it in, such as one from a contest that just ended or from the gym.
- Checks keep them small: a statement's sections and samples come to at most 512 KB, and its source is an `https` link. Code is at most 64 KB, Codeforces' own limit, and a language is a short lowercase id (`cpp`, `python`).
- The workspace reads them with your session. Only the server writes them, with the secret key: drafts and templates through owner-only Server Actions, statements through the capture route, which checks its own token.

Analytics (tag grid, histograms, weak-tag ranking) are SQL views over `cp_submissions` and `cp_problems`, not stored tables, so they’re always current. Every view is `security_invoker`: it reads with the caller’s rights, so the tables’ row-level security still applies, and signed-out visitors can read none of them.

Milestone 3 added the first two:
- `cp_solved_problems`: each problem’s first Accepted.
- `cp_accepted_days`: India-time days with at least one Accepted, for the streak.

Milestone 4 added four for /analytics. They return counts only; the app works out the rates.
- `cp_problem_attempts`: one row per problem tried, with its rating, tags, first Accepted (if any) and the wrong attempts before it. The next two views count from it.
- `cp_tag_rating_stats`: per tag and 100-point rating band, the problems tried and solved, and the wrong attempts before solving. Unrated problems and the `*special` tag are left out.
- `cp_solved_by_rating`: per problem rating, the problems tried and solved. Unrated problems share a null rating, so the page can say how many it leaves out.
- `cp_daily_accepted`: Accepted submissions per India-time day, re-solves included, for the heatmap.

What the analytics count:
- **Attempt:** any submission except a compilation error, a skipped one or one still being judged. Contest, practice and virtual submissions all count.
- **Wrong attempts:** the attempts on a problem before its first Accepted.
- **Weak cell:** a tag-grid cell with at least 3 problems tried and 60% or fewer solved. The five lowest solve rates are marked; ties go to more wrong attempts per solve.

## Design direction

A quiet dark tool built for long practice sessions, following the [Website playbook](https://claude.ai/artifact/DpagxovBFKGsGeoYHi3kLv). Its “Rules for Claude” block goes into the repo’s `CLAUDE.md` before any UI is built.

From the playbook, applied here:

- **Speed first.** Skeleton loaders instead of blank pages; every action answers within 400 ms.
- **Motion kept small.** Under 300 ms, transform and opacity only, ease-out; buttons scale to 0.97 when pressed; respects reduced motion.
- **Peak moment.** On Accepted: a check-draw animation and the solved count ticking up like an odometer. Nothing flashy elsewhere.
- **Verdicts readable without colour.** Every verdict shows its word or icon as well as green or red.
- **Code font with slashed zeros** in the editor and in IDs, so 0 and O never get confused.
- **Avoid the vibe-coded tells:** no purple-and-black neon, no gradient orbs, no bento grid, no Inter-only type, no icons on every line, no drop shadows.
- **Keyboard-first.** Shortcuts for run, submit, next problem and the command palette, since the hands stay on the keyboard while coding.

Visual options (dark palette, type pairing, layout of the Today page) get mocked up in a Design canvas at milestone 2, before the UI code is written.

## Build order

Eight milestones, and a 6b split off milestone 6, each shippable to Vercel on its own. Each one starts with `/ecc:plan` in Claude Code and ends with `/code-review` before merging.

1. **Foundations.** Next.js repo, Supabase project, GitHub login locked to your account, deploy an empty shell to Vercel.
2. **Design pass.** Mock the Today page and the workspace, pick palette and type, write `DESIGN.md` and add the playbook rules to `CLAUDE.md`.
3. **Codeforces sync.** Pull your submissions, rating history and the problemset into Supabase; scheduled refresh.
4. **Analytics v1.** Rating graph, tag-by-rating grid, histogram, heatmap.
5. **Problem workspace.** Statement, editor, sample runner, drafts. The way in: an "Open a problem" box and your drafts list on Problems.
6. **Submit + verdict loop.** Handoff submit (code copied, submit page opened, the form filled in by the userscript), verdict polling, and an Accepted counted as solved at once.
   - **6b. Solutions and upsolve**, split off milestone 6 so it kept to the submit loop: GitHub commit on Accepted (a private `cp-solutions` repo, a fine-grained token for that repo only, one file per problem and language, overwritten on a re-solve), and the upsolve queue on Today.
7. **Contests.** Codeforces only: the calendar, the register handoff, live contest mode with your friends' standings, and the round's problems in the upsolve queue. AtCoder and LeetCode contests move to version 2.
8. **Recommendations and the problem browser.** The full problem browser on /problems, Today's four daily picks with skip and "not today", and a link from each cell of the Analytics tag grid to the browser on that tag and rating.

Version 2 (LeetCode and AtCoder) starts after milestone 8.

## Risks and early tests

Four things could change the plan, so each gets a short test in milestone 1 before the features that depend on it.

| Risk | Test | Fallback if it fails | Result (M1, 25 Dec 2026) |
| --- | --- | --- | --- |
| Codeforces problem statements can’t be fetched from Vercel (Cloudflare) | Fetch one problem page from a Vercel function | Statement opens in a side tab, or a statement cache filled from your own browser | Blocked: Cloudflare challenge, HTTP 403 (`cloudflare_challenge`, from bom1) |
| LeetCode rejects submissions from Vercel’s servers | Submit one easy problem with your session cookie from a Vercel function | Handoff submit, same as Codeforces | Not run yet: session cookies not set (`not_configured`). The M1 probe only checks sign-in; it doesn’t submit |
| Sample-run service limits too tight (Judge0 free tier) | Run 50 C++ compiles in a day | Self-host Judge0 on a free VM | Not run: ce.judge0.com returned HTTP 502 twice (`unexpected_response`), so not even one compile ran |
| Codeforces API rate limit during live polling | Poll every 5 s for 10 minutes | Poll only after a submit, back off to 15 s | API reachable from bom1: `ok`, 5 submissions in 259 ms. Milestone 6 took the fallback: it polls only while a submission is pending, one call at a time (below) |

Scheduled syncing (resolved in milestone 3): Vercel’s free cron runs only once a day, so all scheduled syncing lives in Supabase.
- Supabase pg\_cron runs a job every 10 minutes.
- pg\_net then calls the app’s `POST /api/sync/codeforces` with a bearer secret kept in Supabase Vault.
- The route syncs submissions and rating every run, contests hourly and the problemset daily.

Statements and sample runs (resolved in milestone 5):
- **Statements** use the "cache filled from your own browser" fallback. A Violentmonkey userscript sends each Codeforces problem page you open to `POST /api/statements`, with a token of its own; "Open on Codeforces" stays as the link-out. Until a problem is captured, Custom input with an expected output stands in for its samples.
- **Sample runs** moved from Judge0 to Vercel Sandbox. From a snapshot with g++ and Python 3 (and `<bits/stdc++.h>` precompiled), a click reaches its verdicts in about 5 s: about 1.4 s to start the sandbox, 1 s to write the files, 1.6 s to compile and 1 s to run every sample in one command (medians of five timed runs in `bom1`).

Submit and verdicts (resolved in milestone 6):
- **Submit** hands off. The workspace copies your code and opens Codeforces' submit page for the problem (`/contest/<id>/submit/<index>`) in a new tab. With the userscript, the form is filled in too: the problem, the language (C++ as GNU G++20 64-bit, Python as PyPy 3 64-bit) and the code. You click Submit on Codeforces, whose form has a Cloudflare check of its own.
- **Verdicts** come from the official API. While a submission is pending, the page asks `POST /api/submissions/watch`, one check at a time; each reads your newest ten submissions from `user.status`.
  - Each check says how long ago Submit was pressed. The server turns that into a start on its own clock, five seconds early, and the newest submission to the problem made since then is yours, so a slow, failed or empty first reply can't lose it or pick up an older one.
  - Checks go every 3 s, every 10 s after two minutes and 6 s after a failure (each gives up after 25 s), carry on while you're on other pages of the app, and stop after ten minutes, with Check again.
  - During a live round, a verdict on pretests reads "Pretests passed" and isn't called solved.
- **Solved at once.** The watch saves a final verdict to `cp_submissions` as the sync saves it, problem first. The solved counts, the streak and the analytics are views over that table, so an Accepted shows everywhere without waiting for the sync. A submission still being judged is only ever inserted, never written over a saved verdict, so a sync that read it mid-judging can't undo the watch's save.

Contests (resolved in milestone 7):
- **Standings.** Codeforces serves a regular round's `contest.standings` only to anonymous requests with no extra parameters, so `handles=` and `showUnofficial` are refused. The whole table comes every time (7 MB and 7,910 rows for a Div. 3 round in December 2026; more for a Div. 2), so the server reads it at most once per 5 minutes per round, under a 90-second lease that several open tabs share, and keeps only your line and your friends'. Replies over 64 MB aren't read. Virtual and unofficial participants aren't in that table, so they never show.
- **Friends.** `user.friends` needs your API key (`CF_API_KEY` and `CF_API_SECRET`, signed with SHA-512 as Codeforces asks), and the list is cached for a day. Without the key, `CF_FRIEND_HANDLES` lists handles instead, for now: a friends list you edit in the app's settings comes later and replaces it. Their ratings come from one `user.info` request, for the rank colours.
- **Polling.** The contest view and Today's live panel ask `POST /api/contests/live` every 30 s while the tab is visible, and every 60 s after the end until the system tests are done (4 hours at most). A poll waits while a verdict watch is checking. Each poll saves your newest round submissions and refreshes the standings when they're 5 minutes old.
- **Rate limit.** Every Codeforces request from the sync, the watch and the live route first takes the shared 2-second slot in Postgres, so separate functions can't burst past the limit together.
- **Registration.** Read by the userscript from codeforces.com/contests while you're signed in: a row whose last column says "Registration completed" is registered, one with a Register link isn't.
- **Failed on test 1.** Codeforces doesn't count a run that failed on test 1 as a rejected attempt (it usually means the wrong file or problem was submitted), as it doesn't count a compile error; a run that passed test 1 and failed a later one counts. Checked against the standings and the same accounts' submissions on round 2301 (CF rules) and on rounds 2305 and 2293 (ICPC rules): in every sampled problem with a failure on test 1 (22 on CF, 50 on ICPC) the rejected-attempt count skipped it. So in the contest views (the Problems card and Today's live panel), for CF and ICPC rounds, a problem's failures on test 1 are shown as "failed test 1", apart from "N wrong"; IOI rounds, and kinds not checked, keep counting them as wrong. The friends table already shows Codeforces' own counts. The upsolve queue and the workspace still count every judged attempt.
- **SKIPPED runs.** When a later solution of yours replaces one, Codeforces marks the earlier run SKIPPED, and its standings count that run as a rejected attempt if the problem was accepted afterwards (38 of 38 sampled problems on round 2301); with no Accepted after it, they don't (44 of 44 on ICPC rounds 2293 and 2295, where it was the last run or only failed runs followed). The contest views count a SKIPPED run the same way. The upsolve queue ignores it, as before.
- **Two ranks.** Codeforces keeps two lists for a finished round, and they can place you differently: the official standings (`contest.standings`) and the rating changes (`contest.ratingChanges`). In Good Bye 2026 an account was 3876th in the standings but 4574th in its rating change. The rating changes list 15,345 people and today's standings 9,108; 698 of the people missing from the standings ranked above that account when it was rated, and 3876 + 698 = 4574, which also held for the 6,000 other accounts checked. The likely cause is that Codeforces took those participants out of the standings after the ratings were worked out (the API doesn't say). The dashboard shows the standings rank as "Rank" (the number in the friends table, as on Codeforces' standings page) and the rated rank beside the rating change ("rated at rank 4574", only when it differs), or as "Rated rank" when the standings weren't read.
- **Final tables.** After each run, the sync reads one finished round's standings that are due, for rounds you were in that ended in the last 3 days: the first read after the system tests, and one more 2 days after the round's end. Codeforces can still take participants out of a table in between (the 698 in Good Bye 2026), so the first read is labelled "read once more 2 days after the round", and only the second is "Final standings". Opening a finished round's contest view reads whichever is due at once. The Last round card and the contest view therefore have the tables though no view was open when they came due.

Problem browser and picks (resolved in milestone 8):
- **Size.** Codeforces' problemset is 11,652 problems (97% rated, 38 tags, about 500 per 100-point band around 1500 to 1800), so the browser filters and pages in Postgres, 50 a page with numbered pages, and nothing is virtualised: every page is an address, and 50 server-rendered rows are light on a phone.
- **The URL is the view.** A bare `/problems` opens on your level (unsolved, rated your rating −100 to +300 in 100s: 1400 to 1700 for 1470, lowest rated first) and says so. Any filter key in the URL, even an empty one a form sends, makes it explicit; `view=all` (the "Clear filters" link) is the whole problemset; "Back to my level" returns. Every value read from a URL is validated: ratings clamped to 800–3500, a known tag list, a 60-character search, a page from 1 to 1000. The filters are a plain GET form, so nothing needs JavaScript; the 38 tags are one collapsed control.
- **Search.** Text that looks like an id ("1985 f", "cf1985F") matches the start of an id, and any text matches part of a name; both are tried, and `%` and `_` are taken literally.
- **Round types** come from the round's name (81% of finished rounds are Div. 1 to 4, Div. 1 + 2, Educational or Global; the rest, ICPC mirrors, Kotlin Heroes, Good Bye and Hello, are "Other").
- **Picks: four, kept for the day.** The first time anyone asks on an India-time day, the app chooses four and stores them, so they don't shuffle as your stats move. Three are weak-tag picks at levels `⌈R/100⌉·100` and 100 above (1500 and 1600 for a rating of 1470); one is a stretch pick at `⌊R/100⌋·100 + 200` and `+ 300` (1600 and 1700) on a tag you haven't practised lately. An unrated account is banded by the 75th-percentile level of what it has solved.
- **Scoring.** A tag's evidence is pooled over your rating −200 to +300, where you have attempts to go on. A weak pick needs the weak-cell rule's 3 attempts, and tags are ranked by 50% how much you miss (a solve rate smoothed with one imaginary solve and one imaginary failure), 25% wrong attempts per solve and 25% days since you tried the tag; a tag picked in the last 2 days counts for 70%. The reason line quotes the signal that decided it ("dp at 1500: your weakest cell (3 of 5 solved)"). The stretch pick takes the tag you've practised least (never counts as 60 days, with at least 5 problems to choose from). One pick per tag. Within a tag, the level where you're weakest, then the problem with the best day-seeded score, half chance and half how many people solved it. A slot nothing fits falls back step by step and stays empty rather than offering something off.
- **What it leaves out.** Problems you've solved or that are on your upsolve queue; unrated or untagged ones and `*special`; ones solved by fewer than 1,000 people (100 when that leaves too few); ones from rounds that ended less than 30 days ago, which you may want to take as a virtual contest; ones offered in the last week; ones you skipped in the last 2 weeks.
- **Skip and Not today.** Skip swaps the pick for the next best in its slot and rests the skipped problem for 2 weeks. Not today hides it for today with no replacement; Put back undoes it, and the problem may come back tomorrow. Both are owner-only Server Actions.
- **Practice by tag.** Each cell of the Analytics tag grid, and each line of its Weakest list, links to the browser on that tag at that rating: unsolved, most solved first.
