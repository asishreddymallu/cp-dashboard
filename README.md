# CP Dashboard

A personal competitive programming dashboard: one place to see what to solve, solve it, and track progress. The full plan is in [docs/SPEC.md](docs/SPEC.md).

Stack: Next.js 16 (App Router, TypeScript, Tailwind) on Vercel, Supabase (Postgres + Auth). Functions run in Vercel's `bom1` (Mumbai) region, next to the Supabase project in `ap-south-1`.

## Commands

```bash
npm run dev            # http://localhost:3000
npm run build
npm run lint
npm run typecheck
npm test               # unit tests (Vitest)
npm run test:coverage  # with the 80% coverage gate on lib/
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
