# CP Dashboard

A personal competitive programming dashboard: one place to see what to solve, solve it, and track progress. The full plan is in [docs/SPEC.md](docs/SPEC.md).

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

**Sync now** on the Today page runs the same sync at once. A 90-second lease keeps a scheduled run and Sync now from overlapping. Calls to Codeforces are spaced 2 s apart and retried with backoff. A part that fails keeps its data, records why in `cp_sync_state.last_error`, and is tried again on the next run. Today shows the reason under the "Last synced" line.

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

## Health checks

Owner-only `GET` endpoints. Open them in the browser while signed in. Each returns JSON with `ok`, `verdict`, `message`, `httpStatus`, `details`, `region`, `durationMs` and `checkedAt`. The status is `200` when the check passes and `503` when it doesn't.

| Endpoint | Checks | Verdicts |
| --- | --- | --- |
| `/api/probe/cf-problem` | This server can fetch a Codeforces problem page (4A) without Cloudflare stopping it | `statement_fetched`, `cloudflare_challenge`, `cloudflare_blocked`, `unexpected_page` |
| `/api/probe/cf-api` | The Codeforces API answers `user.status` for `Asish_Uchiha` | `ok`, `api_failed`, `cloudflare_*`, `unexpected_response` |
| `/api/probe/leetcode-auth` | LeetCode accepts the session cookie from this server (read-only `userStatus` query, nothing is submitted) | `signed_in`, `cookie_expired`, `graphql_error`, `cloudflare_*`, `not_configured` |
| `/api/probe/judge0` | Judge0 compiles and runs one C++ program. Uses one submission of quota. | `compiled_and_ran`, `compile_error`, `wrong_output`, `run_failed`, `auth_failed`, `rate_limited`, `timeout_waiting`, `not_configured` |

Every check can also report `timeout` or `network_error`. On `cookie_expired`, copy fresh `LEETCODE_SESSION` and `csrftoken` cookies from leetcode.com into `LEETCODE_SESSION` and `LEETCODE_CSRF_TOKEN`, then redeploy.

The checks identify themselves with an honest User-Agent and never try to get past bot protection. A Cloudflare verdict is a finding to plan around, not something to work around.
