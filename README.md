# Kernel

A personal system, one site for the things I run through college. Its first module, **Practice**, is a competitive programming dashboard: one place to see what to solve, solve it, and track progress. The **Planner** (courses, deadlines and to-dos now; the timetable and a daily plan next) is its second. The plans are [docs/SPEC.md](docs/SPEC.md) and [docs/PLANNER.md](docs/PLANNER.md).

Kernel was called CP Dashboard until 31 Dec 2026. It's deployed at https://kernel-asish.vercel.app; its first address, https://cp-dashboard-mu.vercel.app, serves the same deployment and still works, and Supabase's scheduled sync still calls it (`cf_sync_url` in Vault).

Stack: Next.js 16 (App Router, TypeScript, Tailwind) on Vercel, Supabase (Postgres + Auth). Functions run in Vercel's `bom1` (Mumbai) region, next to the Supabase project in `ap-south-1`.

## Commands

```bash
npm run dev            # http://localhost:3000
npm run build          # then checks that no server secret reached a browser bundle
npm run lint
npm run typecheck
npm test               # unit tests (Vitest), plus the migrations in PGlite
npm run test:coverage  # with the 80% coverage gate on lib/ and components/
```

## Setup

Do these steps on localhost, before the first Vercel deploy. That way sign-ups are already closed by the time the app has a public URL.

1. **Supabase.** Create a project in Mumbai (`ap-south-1`). In Authentication → Sign In / Providers, turn off **Email** (it's on by default) so GitHub is the only way in.
2. **GitHub OAuth app.** On GitHub → Settings → Developer settings → OAuth Apps → New, set the callback URL to `https://<project-ref>.supabase.co/auth/v1/callback`. Put its Client ID and secret in Supabase → Authentication → Sign In / Providers → GitHub.
3. **Redirect URLs.** In Supabase → Authentication → URL Configuration, allow exactly `http://localhost:3000/auth/callback`. Leave out wildcards: this list is what keeps OAuth codes from going to any other site.
4. **Env vars.** Copy `.env.example` to `.env.local` and fill it in. Every variable is described there.
5. **Owner lock.** Only one Supabase user may use the app:
   1. Run `npm run dev`, open `/login`, and sign in with GitHub. The app turns you away because `OWNER_USER_ID` isn't set yet. That's expected.
   2. Copy your user ID from Supabase → Authentication → Users into `OWNER_USER_ID`, then restart and sign in again.
   3. Turn off **Allow new users to sign up** in Supabase → Authentication → Sign In / Providers, so no other account can ever be created. Your existing account can still sign in.

Access is decided by the Supabase user ID in the signed session, not by GitHub username, because the username lives in user-editable metadata. While `OWNER_USER_ID` is unset or wrong, nobody gets in.

## Deploy (Vercel)

1. Import the GitHub repo in Vercel. Every push to `main` deploys to production. Other branches get preview URLs.
2. Add the same env vars under Project → Settings → Environment Variables, then redeploy. `NEXT_PUBLIC_*` values are baked in at build time.
3. In Supabase → Authentication → URL Configuration, set the Site URL to `https://<your-app>.vercel.app`. Add exactly `https://<your-app>.vercel.app/auth/callback` to the redirect URLs (plus one exact entry per preview URL you want to sign in on).
4. `vercel.json` pins functions to `bom1`.

## Codeforces sync

Your Codeforces submissions, rating history, the contest list and the problemset are copied into Supabase, in the `cp_` tables. Every 10 minutes Supabase's pg_cron starts a job, and pg_net sends `POST /api/sync/codeforces` with a bearer secret. Each run syncs whatever is due:

| Part | Codeforces method | How often |
| --- | --- | --- |
| Submissions | `user.status` | Every run. The first run backfills everything; later runs fetch only new ones. |
| Rating history | `user.rating` | Every run |
| Contest list | `contest.list` | Hourly |
| Problemset | `problemset.problems` | Daily |

**Sync now** on the Today page runs the same sync at once. A 90-second lease keeps a scheduled run and Sync now from overlapping. Calls to Codeforces are spaced 2 s apart, through one slot in Postgres that the verdict watch and the contest view share, and retried with backoff. After a run, the sync also reads one finished round's standings that are due, for rounds you were in (see "Contests"). A part that fails keeps its data, records why in `cp_sync_state.last_error`, and is tried again on the next run. Today shows the reason under the "Last synced" line.

If you change your Codeforces handle, the old one stops working: `user.status` and `user.rating` answer "not found". The sync then asks `user.info` about the old handle, which still answers with the new one, saves the new handle in `cp_accounts`, keeps the old one in `previous_handles`, and carries on. A contest table read under an old handle still marks your line.

### Env vars

The sync needs two more variables, both server only:
- Put them in `.env.local` for `npm run dev`.
- Put them in Vercel for Production and Preview, marked Sensitive, then redeploy. Env changes only reach new deployments.

| Name | Value |
| --- | --- |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys → Secret keys → create one. It starts with `sb_secret_`. |
| `CRON_SECRET` | The output of `openssl rand -hex 32`. It must be at least 32 characters. |

The secret key bypasses row-level security, so only server code may use it:
- `lib/supabase/admin.ts` imports `server-only`, so a client import of it fails the build.
- `npm run build` also fails if either variable's name or value turns up in a browser bundle.

### Migrations

The schema lives in `supabase/migrations`. `npm test` runs it in PGlite, an in-process Postgres, and checks the row-level security before anything reaches Supabase.

Apply it with the Supabase CLI. The version is pinned and runs through npx, so it isn't a project dependency. It needs only your Supabase login, not the database password:

```bash
npx supabase@3.8.0 login
```

```bash
npx supabase@3.8.0 link
```

```bash
npx supabase@3.8.0 db push --remote --dry-run
```

```bash
npx supabase@3.8.0 db push --remote
```

`link` asks which project to use. If it asks for a database password, press Enter to skip it. The dry run lists the migrations it would apply. The real push lists them again and asks before changing anything. `npx supabase@3.8.0 migration list --remote` shows which migrations are applied.

### Switching the schedule on

The migrations create the cron job, but it does nothing until Supabase Vault holds the route's URL and the secret. Add both once the route is deployed to production, in Supabase → Integrations → Vault → Add new secret:

| Vault secret | Value |
| --- | --- |
| `cf_sync_url` | `https://<your-app>.vercel.app/api/sync/codeforces` |
| `cf_sync_secret` | The same value as `CRON_SECRET` in Vercel's Production environment |

You can also add them in the SQL editor:

```sql
select vault.create_secret('https://<your-app>.vercel.app/api/sync/codeforces', 'cf_sync_url');
select vault.create_secret('<the CRON_SECRET value>', 'cf_sync_secret');
```

- **Pause:** delete either secret.
- **Rotate:** set a new `CRON_SECRET` in Vercel, redeploy, then update `cf_sync_secret` to match.
- **Previews:** the schedule only calls production. A preview syncs when you press Sync now.

### Checking that it runs

In Supabase → SQL Editor:

```sql
-- The job's latest runs. "succeeded" only means the request was sent.
select status, return_message, start_time
from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'codeforces-sync')
order by start_time desc
limit 5;

-- The route's replies. pg_net keeps them for 6 hours.
select created, status_code, timed_out, error_msg, content
from net._http_response
order by created desc
limit 5;

-- Each part's last run, last success and last error.
select resource, last_run_at, last_success_at, last_error
from cp_sync_state
order by resource;
```

The route's status codes:

| Status | Meaning |
| --- | --- |
| `200` | Every due part synced |
| `502` | A part failed; the body says which |
| `409` | Another sync holds the lease |
| `401` | The secret is missing or wrong |
| `500` | The server isn't configured, or the sync couldn't start |

Vercel's function logs have the details on lines starting `[sync]`. A second job, `cron-history-cleanup`, deletes `cron.job_run_details` rows older than 7 days once a day.

## Workspace

`/problems/1985F` is where you solve problem 1985F: the statement on the left, the editor on the right and the tests panel under it. You get there from Problems, by id or link, or from your drafts.

- **Statements** come from your own browser, because Codeforces sends this server a Cloudflare challenge (see "Health checks"). A userscript posts each Codeforces problem page you open to `POST /api/statements`.
- **Runs.** Run samples (Ctrl Enter) and Run custom input (Ctrl Shift Enter) run your code in a Vercel Sandbox microVM in `bom1`, about 5 s from click to verdicts. C++ compiles with `g++ -std=c++20 -O2 -DONLINE_JUDGE -Wno-unused-result`: as on Codeforces, plus a flag that hides the warning Ubuntu's glibc gives every unchecked `scanf`. Python runs with `python3`. The page sends each run to `POST /api/run`, which needs your session and takes JSON from the dashboard's own pages only. It isn't a Server Action, because Next runs a page's actions one at a time and a minute-long run would hold up your draft saves.
- **Drafts** save per problem and language 1 s after you stop typing, on Ctrl S and when you leave the page. The browser keeps a copy until the server has it, and both are stamped with the browser's clock, so the newer one opens next time. "Save as my template" sets the code new problems start from.
- **Submit** (Ctrl Shift S) copies your code and opens Codeforces' submit page for the problem in a new tab (`/contest/<id>/submit/<index>`, or `/gym/…`). With the userscript, the form is already filled in; either way, you click Submit on Codeforces.
- **Verdicts.** The bar under the tests then follows the newest submission to the problem made since the press. While it's pending, the page asks `POST /api/submissions/watch`: every 3 s, every 10 s after two minutes, still while you're on other pages of the app, and it stops after ten minutes with Check again. Each check reads your newest ten submissions from `user.status`, and a final verdict is saved at once, as the sync saves it, so an Accepted counts as solved without waiting for the sync. The route needs your session, as `/api/run` does.
- **Firefox and the shortcut.** Firefox lets a page open a tab on a click but not on a key press, so Ctrl Shift S finds the tab blocked: the bar's "Open the submit page" link then takes focus, and Enter opens it. To have the shortcut open it straight away, allow pop-ups for the dashboard (Firefox offers this in the bar it shows).

### Env vars

Two more server-only variables (and two for "Solutions on GitHub" below). Drafts, templates, statements and the verdicts the watch saves are written with `SUPABASE_SECRET_KEY`, as the sync is.

| Name | Value |
| --- | --- |
| `RUNNER_SNAPSHOT_ID` | The id `scripts/sandbox-snapshot.mjs` prints, `snap_…` |
| `STATEMENT_CAPTURE_TOKEN` | The output of `openssl rand -hex 32`, at least 32 characters. Mark it Sensitive in Vercel. |

### The runner snapshot

Each run starts a 1-vCPU sandbox from a snapshot, writes your code and the tests, runs one command that compiles once and runs every test, then deletes the sandbox after replying. Sandboxes are made non-persistent, so a run leaves no snapshot or stopped sandbox behind. To build the snapshot:

1. Get an OIDC token for the scripts: `vercel link`, then `vercel env pull .env.vercel`.
2. Run `node --env-file=.env.vercel scripts/sandbox-snapshot.mjs`. It installs g++ and Python 3 on Ubuntu, precompiles `<bits/stdc++.h>` for the flags the runner uses, and keeps the snapshot with no expiry.
3. Put the id it prints in `RUNNER_SNAPSHOT_ID`, in Vercel and in `.env.local`. `scripts/sandbox-timing.mjs` times five runs from it.

Deployed, functions reach Sandbox with Vercel's own OIDC token. `npm run dev` needs `VERCEL_OIDC_TOKEN` in `.env.local`; `vercel link` writes it there, and it lasts 12 hours.

Per run: 30 s to compile; each test gets twice the problem's time limit (5 s when unknown), at most 10 s; all tests 20 s together, at most 10 of them; a 256 MB stack, as on Codeforces; 64 KB of output kept per test and 4 MB written at most. Code is at most 64 KB and each input or expected output 256 KB; the page says which is over before sending. The Hobby allowance is 5 CPU-hours, 5,000 sandboxes and 15 GB of snapshots a month. When it runs out, runs say so and stop until next month.

### Statement capture

1. Install Violentmonkey in the browser you open Codeforces in.
2. Open `https://<your-app>/capture.user.js` and install it.
3. On a Codeforces problem page, open the Violentmonkey menu → **Set the Kernel capture token**, and paste `STATEMENT_CAPTURE_TOKEN`.
4. Open any problem. A badge says "Saved to Kernel", and the workspace shows the statement when you come back to it.
5. From version 1.3.0, open [codeforces.com/contests](https://codeforces.com/contests) while signed in to Codeforces now and then. The script reads which rounds you're registered for ("Registration completed" in a round's last column) and sends them to `POST /api/contests/registrations` with the same token; a badge says "Registrations sent to Kernel". Codeforces' API can't tell, so this is how the banner knows. Once a round's registration closes, its row says "Registration closed" to everyone, so the script leaves that round's last answer as it was: open the page while registration is still open.

The script reads the page as Codeforces sent it, so the maths is still TeX, and takes the samples from the page on screen. The server checks the token in constant time before reading anything, then reads at most 600 KB. It keeps only Codeforces problem pages, cuts each section down to an HTML allowlist with its addresses resolved against the problem's page, and saves it. The workspace cleans the HTML again before showing it.

| Status | Meaning |
| --- | --- |
| `200` | Saved |
| `400` | Not a capture it can read, or not a Codeforces problem page |
| `401` | The token is missing or wrong |
| `413` | Over 600 KB sent, or over the 512 KB of sections and samples the table keeps |
| `500` | The save failed |
| `503` | `STATEMENT_CAPTURE_TOKEN` isn't set |

**The submit form.** From version 1.2.0 the script also fills in Codeforces' submit form. On the dashboard (the deployed one, and the address set in the menu, checked when you press Submit), it takes the code Submit hands over. On one of this team's previews (`cp-dashboard-…-asish5.vercel.app`, or `kernel-…-asish5.vercel.app` once the Vercel project is renamed) or on localhost, Submit is left alone and a badge says to choose **Use this site as my dashboard address** in the menu, which is there on the dashboard's own pages. On Codeforces' submit page, a handoff under ten minutes old for that page's problem fills in the problem, the language (C++ as G++20 64-bit, whether the list says "GNU G++20 … (64 bit, …)" or "C++20 (GCC 13-64)", and Python as PyPy 3 64-bit) and the code, and a badge says so. An older handoff fills nothing in, and its badge says why. It never clicks Submit. With no handoff waiting the submit page stays quiet, so when the form comes up empty, open the browser's console on the dashboard page and on the submit page: the script's lines start with `[Kernel]` and say what it did and why. Violentmonkey updates the script from `/capture.user.js` on its own; to update at once, open that address again.

**Kernel's two addresses** (version 1.4.0). The script treats https://kernel-asish.vercel.app and https://cp-dashboard-mu.vercel.app both as the deployed Kernel: it takes Submit on either, and sends neither the Vercel bypass secret. It sends to the new address, also when the old one was saved in the menu, and updates itself from the new address. It keeps the name and namespace it was first installed with ("CP Dashboard: save Codeforces statements"), because Violentmonkey knows a script by those two: an update replaces the installed copy and keeps its token, where a new name would install a second copy without one.

**Previews and localhost.** The menu's **Send to another dashboard address** (on a Codeforces page) takes any link on that site; empty goes back to the deployed one. **Use this site as my dashboard address** does the same from the dashboard's own page. Previews sit behind Vercel's login, which can stop the script's request; the badge then says "Vercel's login stopped this". In that case:

1. Create a secret in Vercel → Project → Settings → Deployment Protection → Protection Bypass for Automation.
2. Paste it into **Set a Vercel bypass secret (previews only)**. The script sends it only to an address you set, never to the deployed dashboard.
3. Delete the secret in Vercel after the check: it opens every preview of the project.

Function logs: `[run]` for runs, `[statements]` for captures, `[watch]` for verdict checks, `[drafts]` and `[workspace]` for saves and reads.

## Solutions on GitHub

Every Accepted you submit from the workspace is committed to a private repo of your own, one file per problem and language: `codeforces/2227/A.cpp`, `codeforces/2000/G2.py`, or `codeforces/gym/102035/A.cpp`. Each file starts with a few comment lines: the problem's name and link, its rating and tags, the submission's link, time, memory, language and date. Solving a problem again overwrites its file, and git keeps the old versions.

- **What's committed** is the code in the editor when you pressed Submit, the same code the userscript filled in. Codeforces' API never returns source code, so if you change the code on Codeforces before clicking Submit, the repo gets the dashboard's version. The header says "as sent from the dashboard". If Codeforces judged a different language from the one you submitted from the workspace, nothing is saved.
- **How it gets there.** Once the verdict bar shows an Accepted, the page sends the code to `POST /api/solutions` (owner only). The server keeps the code in `cp_solutions` at once, then commits it. The bar then shows **Saved to GitHub ↗** and, if the problem was on the upsolve queue, "cleared from upsolve". If the watch stops after ten minutes while the submission is still being judged, the page sends the code anyway: it waits on the server, and goes to GitHub if the verdict turns out Accepted.
- **Checks.** Before committing, the server checks the submission: to the same problem, Accepted, in the language the workspace sent. Until the verdict is in the database (the watch couldn't save it, or it's still being judged), the code waits for the next sync to bring it. A solution whose verdict hasn't come in a day later is given up on.
- **When it can't commit**, the code waits in `cp_solutions` and each sync commits up to three waiting solutions, the least-tried first, so nothing waits behind others for long. That covers GitHub being down, the token being missing, malformed or expired, a public repo (nothing is ever committed to one: Codeforces forbids publishing code during a round), and an Accepted on pretests in a live round, which waits for the system tests (if those fail it, it's never committed). The bar says which, with Retry where retrying can help. A save the page couldn't get through is kept in the tab through a reload, which sends it again.
- **Never twice.** A short lease on each row stops two tabs, or a tab and the sync, from committing the same submission. A file whose header already names the submission is recorded with the commit that named it, not committed again, and an older Accepted never overwrites a newer one.
- **Submissions made on Codeforces itself** have no code here, so they're skipped. In the workspace's Submissions tab, an Accepted shows **GitHub ↗** when its code is saved, "Not on GitHub yet" while it waits, and "—" when it wasn't submitted from the dashboard.

### Setting it up

1. **The repo.** On GitHub, create a new repository named `cp-solutions`, **Private**, with a README so it has a branch.
2. **The token.** GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token:
   - Name: `cp-dashboard solutions`. Expiration: 366 days, with a calendar reminder to replace it.
   - Repository access: **Only select repositories** → `cp-solutions`.
   - Permissions → Repository permissions → **Contents: Read and write**. GitHub adds Metadata: Read-only by itself. Nothing else.
3. **The variables**, in Vercel (Production and Preview, the token marked Sensitive) and in `.env.local`. Then redeploy:

| Name | Value |
| --- | --- |
| `GITHUB_SOLUTIONS_TOKEN` | The token, `github_pat_…`. A classic `ghp_` token is refused: it can reach every repo you have. |
| `GITHUB_SOLUTIONS_REPO` | `owner/name`, such as `asishreddymallu/cp-solutions` |

Until both are set and usable, Accepted code waits in Supabase, and the first sync after you set them commits it; the bar says which variable is missing or malformed, and the `[solutions]` log names it too (never its value). When the token expires, the bar and the Submissions tab say "Not on GitHub yet", and a new token clears the backlog over the next few syncs, three a sync.

Function logs: `[solutions]`.

## Upsolve queue

Today lists the problems you tried and haven't solved, newest attempt first. "Tried" means at least one judged submission: compile errors, skipped submissions and ones still being tested don't count. Each row shows when you last tried and how many wrong attempts you made (or, for a single one, what went wrong), the rating, **Solve** (opens the workspace) and **Dismiss**.

- A problem leaves the queue when you get an Accepted, when its last attempt is 60 days old, or when you dismiss it. A dismissed problem comes back with your next wrong attempt on it. Undo is there for five seconds after Dismiss.
- Seven rows show; **Show all** opens the rest.
- The queue is the view `cp_upsolve_queue`, computed from your submissions, so nothing needs updating. Dismissals are rows in `cp_upsolve_dismissals`.
- A round's own attempts wait until its system tests are done, so the queue doesn't fill up mid-round. Then its problems join with the round's name, and so do problems you opened in it (captured the statement or started a draft before its end) and never submitted, as "not submitted".

## Problem browser

`/problems` lists every Codeforces contest problem, 50 a page, below "Open a problem" and "Your drafts". Each row opens in the workspace and shows your status on it in words.

- **Filters** are a plain form, so the URL is the view and can be bookmarked: status (unsolved, tried, not tried, solved), round type (Div. 1 to 4, Div. 1 + 2, Educational, Global, other), rating from and to, tags (any or all of the chosen), and a search by id ("1985 f" works) or part of a name. Sort by rating, newest round or most solved; click the sort in use to turn it around.
- **With nothing in the URL** it opens on your level: unsolved problems rated from your rating −100 to +300, lowest first, and says so. **Clear filters** shows the whole problemset (`/problems?view=all`) and **Back to my level** returns.
- Each cell of the tag grid on /analytics, and each line of its Weakest list, links here on that tag at that rating.

Function logs: `[problems]`.

## Today's picks

Today shows four problems for the day, each with a line on why. Three are on the tags you solve least, rated from your rating rounded up to 100 to 100 above (1500 and 1600 for 1470); the fourth is a stretch, 200 to 300 above, on a tag you haven't practised lately. They leave out what you've solved, what's on your upsolve queue, problems from rounds that ended in the last 30 days (you may want them as virtual contests), and problems fewer than 1,000 people solved.

- The first visit on an India-time day makes them, and they stay the same all day, however your stats move. Solving one marks it done.
- **Skip** swaps one for the next best and rests that problem for 2 weeks; **Not today** hides it for today without a replacement (**Put back** undoes it).
- They need `SUPABASE_SECRET_KEY` on the server, like the rest of what the dashboard writes; without it Today says so.

Function logs: `[picks]`.

## Planner

Kernel's second module ([docs/PLANNER.md](docs/PLANNER.md)): courses, and the deadlines and to-dos that hang off them, in India time. Its tables start with `pl_` (migration `20270101100000_pl_courses_tasks.sql`), with the same access as the `cp_` tables: the owner reads, and only the server writes, with `SUPABASE_SECRET_KEY`.

- **/courses**: add, edit, archive and restore courses. The short name ("DS") is what quick add matches.
- **/tasks**: Overdue, Today, This week, Later and No date, and Done (30 days) when asked; filter by course, or deadlines or to-dos. Tick one off (5 s to Undo); Edit has every field and Delete (8 s to Undo).
- **Quick add**: press `q` anywhere with the sidebar (not while typing), or Add. Type one line ("DS assignment 3 fri 11:59pm", "CA quiz 2 next tue 9am", "finish portfolio hero 2h") or paste an announcement; check the preview, change anything, then Enter or Add. A kind word makes a deadline only beside a course. Dates are read day first (12/1 is 12 January).
- **Due soon** on Today: overdue first, then the next 7 days.

Function logs: `[planner]`.

### Google trial

Planner part 3, phase 0 ([docs/PLANNER.md](docs/PLANNER.md)): **/settings** (Planner → Settings) finds out what your IITH Google account lets Kernel do before any calendar feature is built. Login stays GitHub-only; Google is a connected account.

- Four steps, each asked of Google on its own: **Connect** (email only), **Kernel calendar** (`calendar.app.created`), **Free/busy** (`calendar.freebusy`) and **Classroom** (`classroom.courses.readonly`, `classroom.coursework.me.readonly`).
- **Run trial** makes or reuses a calendar called Kernel, adds a test event and deletes it, reads 7 days of busy times, and lists your active Classroom courses with a few due dates. Each check reads works, blocked (Google said no, with its exact error), error, or not allowed.
- **Disconnect** revokes Kernel's access at Google and deletes the connection.
- The refresh token is sealed with AES-256-GCM before it's stored in `pl_google_connection` (migration `20270101200000_pl_google_connection.sql`), a table no signed-in role reads, the owner included. Access tokens aren't stored.
- If Google stops on its own page ("Access blocked … Error 400: admin_policy_enforced"), that's the step's answer: IITH blocks it.
- The callbacks are registered for kernel-asish.vercel.app, cp-dashboard-mu.vercel.app and localhost:3000 only (Google allows no wildcards), so the trial can't run on previews; it's also switched off there in code, as previews share the production database.
- `/privacy` is public: the consent screen links to it.

Set these in Vercel for **Production only, never Preview** (as secrets), then redeploy. To run the trial from `npm run dev` too, add them to `.env.local` with `SUPABASE_SECRET_KEY`:

| Name | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | The OAuth client's ID (….apps.googleusercontent.com), from Google Auth Platform → Clients |
| `GOOGLE_CLIENT_SECRET` | Its secret. `npm run build` fails if its name turns up in a browser bundle. |
| `GOOGLE_TOKEN_KEY` | 32 random bytes in base64, from `openssl rand -base64 32`. Changing it makes the saved connection unreadable: disconnect and connect again. |

**Classroom import and the Kernel calendar** (round 1): Planner settings imports this semester's Classroom coursework as deadlines (Import now, and every 2 hours) and keeps the Kernel calendar in step both ways (Sync now, every 10 minutes, and right after each task change). The rules are in [docs/PLANNER.md](docs/PLANNER.md). The schedule is a pg_cron job posting to `/api/sync/google` with the Codeforces sync's secret; it does nothing until Vault also has the route's address:

```sql
select vault.create_secret('https://kernel-asish.vercel.app/api/sync/google', 'google_sync_url');
```

Function logs: `[google]`.

## Contests

Codeforces rounds only; AtCoder and LeetCode contests come in version 2.

- **Before.** Today's banner shows the next round within a day: its start in India time, division, rules and length, a countdown, and **Register on Codeforces**. /contests lists every round in the next two weeks. Once the userscript has seen you registered (see "Statement capture"), the banner says so.
- **During.** A round is yours when you're registered, have submitted to it as a contestant, or open its contest view while it runs. Today's banner becomes a live panel, and `/contests/<id>` shows the time left, the problems with their points and your status (solved, pretests passed, tried, testing; a run that failed on test 1 shows as "failed test 1", not as a wrong attempt in CF and ICPC rounds, because Codeforces doesn't count it as a rejected one; and a run replaced by a later accepted one, marked SKIPPED, counts as a wrong attempt, as in its standings), and your and your friends' standings. Opening a problem goes to the workspace, whose Submit opens the round's submit page and whose heading shows the time left.
- **After.** The Last round card on Today (for 3 days) and the contest view keep the friends table, your rank, what you solved and the rating change once Codeforces publishes it. The table is read after the system tests and once more 2 days after the round's end (Codeforces can still take participants out of a standings table meanwhile); only that second read is labelled "Final standings". /contests lists your recent rounds.

How it stays current:
- The contest view and the live panel poll `POST /api/contests/live` every 30 s while the tab is visible, then every 60 s after the end until the system tests are done (4 hours at most). A poll waits while the verdict watch is checking.
- Each poll saves your newest submissions to the round. The standings come at most every 5 minutes per round, whoever asks: a 90-second lease in `cp_contest_standings` stops several tabs from fetching them at once. "Updated 2 min ago" says how fresh they are.
- Codeforces now serves a round's standings only whole, with no filters, so each read downloads the full table (7 MB for a Div. 3, more for a Div. 2) and keeps only your line and your friends'. Virtual and unofficial participants aren't in that table, so they don't show.
- Every Codeforces request takes the same 2-second slot as the sync and the verdict watch.

**Two ranks.** A finished round has a place in Codeforces' official standings and a rank your rating change was worked out at, and they can differ: people ahead of you when ratings were worked out may have been removed from the standings since (in Good Bye 2026, 698 were, so the 4574th place it was rated at became 3876th). Today's Last round card and /contests show the standings rank, which is the number in the friends table, as "Rank", with "rated at rank N" beside the rating change when it differs, or "Rated rank N" when the standings weren't read.

### Friends

Your friends come from Codeforces' `user.friends`, which needs your API key, read once a day. Without a key, list them yourself. Both are server-only variables: set them in Vercel for Production and Preview (the secret marked Sensitive), and in `.env.local` for `npm run dev`, then redeploy.

1. **With your API key** (your friends list as Codeforces keeps it): on Codeforces, open Settings → API ([codeforces.com/settings/api](https://codeforces.com/settings/api)) → **Add API key**, name it `cp-dashboard`, and copy the key and the secret.

| Name | Value |
| --- | --- |
| `CF_API_KEY` | The key |
| `CF_API_SECRET` | The secret. It signs each request and is never sent itself; `npm run build` fails if its name turns up in a browser bundle. |

2. **Without a key:** set `CF_FRIEND_HANDLES` to handles separated by commas or spaces, such as `tourist, Benq`. Up to 100; anything that isn't a Codeforces handle is skipped. A list you edit in the app's settings comes later.

With neither set, the table shows only your own line, and says how to add friends. Function logs: `[contests]`.

## Health checks

Owner-only `GET` endpoints. Open them in the browser while signed in. Each returns JSON with `ok`, `verdict`, `message`, `httpStatus`, `details`, `region`, `durationMs` and `checkedAt`. The status is `200` when the check passes and `503` when it doesn't.

| Endpoint | Checks | Verdicts |
| --- | --- | --- |
| `/api/probe/cf-problem` | This server can fetch a Codeforces problem page (4A) without Cloudflare stopping it | `statement_fetched`, `cloudflare_challenge`, `cloudflare_blocked`, `unexpected_page` |
| `/api/probe/cf-api` | The Codeforces API answers `user.status` for `MalluAsishReddy` | `ok`, `api_failed`, `cloudflare_*`, `unexpected_response` |
| `/api/probe/leetcode-auth` | LeetCode accepts the session cookie from this server (read-only `userStatus` query, nothing is submitted) | `signed_in`, `cookie_expired`, `graphql_error`, `cloudflare_*`, `not_configured` |
| `/api/probe/judge0` | Judge0 compiles and runs one C++ program. Uses one submission of quota. | `compiled_and_ran`, `compile_error`, `wrong_output`, `run_failed`, `auth_failed`, `rate_limited`, `timeout_waiting`, `not_configured` |

Every check can also report `timeout` or `network_error`. On `cookie_expired`, copy fresh `LEETCODE_SESSION` and `csrftoken` cookies from leetcode.com into `LEETCODE_SESSION` and `LEETCODE_CSRF_TOKEN`, then redeploy.

The checks identify themselves with an honest User-Agent and never try to get past bot protection. A Cloudflare verdict is a finding to plan around, not something to work around.
