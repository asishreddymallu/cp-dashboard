# Kernel Planner spec

Jan 1, 2027. The Planner is Kernel's second module, after Practice (`docs/SPEC.md`). The full plan lives in the owner's Kernel spec doc, outside the repo; this file records what the code needs from it and what each part built. UI rules are in `docs/DESIGN.md`.

## Shape

- **Courses are the centre.** Deadlines, the timetable, and later Attendance and Exams all hang off courses, so they're built once and reused.
- **Semester:** classes start Mon 4 Jan 2027. Part 1 works before the timetable is final.
- **One user, India time.** Every date and time is India Standard Time (UTC+5:30, no daylight saving), whatever the browser's or Vercel's zone.

## Build order

1. Rename to Kernel (done, 1 Jan 2027).
2. **Courses, deadlines and to-dos, and quick add** (part 1, below).
3. Timetable and academic calendar (part 2).
4. Write to a "Kernel" Google calendar (part 3).
5. Daily plan: suggested time blocks in free time.
6. Google Classroom trial.

## Part 1: courses, deadlines and to-dos, quick add

**Courses** (`pl_courses`): code (`CS2233`, upper case, unique), name, short name (`DS`: what quick add matches, unique among active courses, never a kind word), credits, professor, one of eight colours, and slot, segments (1–6) and room, which stay optional until part 2. Courses are archived, never deleted: an archived course is out of quick add and the pickers, and its tasks keep it.

**Deadlines and to-dos** share one table, `pl_tasks` (decision 1):

- kind: `assignment`, `quiz`, `lab`, `project` or `exam` (a deadline: needs a course and a due time), or `task` (a to-do: course and due date optional);
- due: a time, or a whole day (`due_all_day`, due 23:59 that day);
- estimate in minutes (at most a week), status (to do, doing, done, with `done_at`), notes (5,000 characters), source (`manual`, `quick_add`, `paste`);
- delete keeps the row (`deleted_at`) so Undo can bring it back.

Quizzes and exams happen at a time: once it passes they leave the lists, never overdue.

**Access** is the Practice tables': signed out nothing; the owner reads through RLS; writes come only from server actions, after the owner check and zod validation, with the secret key.

**Pages:** `/tasks` (Overdue, Today, This week to Sunday, Later, No date, and Done for 30 days when asked; filters for course and deadlines or to-dos in the URL) and `/courses`. The sidebar's Planner group holds both. Today's **Due soon** card, top-right above the picks (decision 4): overdue first, then the next 7 days.

**Quick add** (decisions 2 and 3): `q` (outside fields, no modifiers, not in the workspace) or an Add button opens it.

- **One line:** "DS assignment 3 fri 11:59pm", "CA quiz 2 next tue 9am", "finish portfolio hero 2h". The course is a whole word matching a short name or code, in any case. The kind comes from a keyword table (`assignment`, `asgn`, `hw`, `homework`, `pset`, `quiz`, `lab`, `project`, `proj`, `exam`, `midsem`, `mid-sem`, `endsem`, `end-sem`, `test`), and only beside a course, so "test the login page" stays a to-do. A word right before the kind word that looks like a course you haven't added (a short name in capitals like "CA", or a code with digits like "ma1110", in any case) still counts: "CA quiz 2" with no CA is a quiz titled "Quiz 2", and the course field says "No course called CA", with a button that adds CA (code, name, short name; the next free colour) without leaving quick add. The estimate is "2h", "1.5h", "1h30m" or "45 min". What's left is the title, with a dangling "due" or "by" dropped.
- **Dates** come from chrono-node's British English parser (12/1 is 12 January) at UTC+5:30. A date alone is due 23:59. A bare weekday counts today ("fri" on a Friday). A weekday that has passed, or whose time has passed today, means next week's. A time alone that has passed today means tomorrow. "next tue" is chrono-node's: this coming Tuesday from Friday to Sunday, next week's from Monday to Thursday. The preview always shows the date.
- **Paste an announcement:** every date found, the one after a deadline word ("due", "submit", "by", "before") preferred, else the first still to come; the others are offered as choices. The course is its code ("CS2233" or "CS 2233") or its short name as written, and a kind word counts without a course (the form then asks for one). The title is "Assignment 3"-style, else the first line that isn't a greeting. The announcement can be kept as notes. It all runs in the browser.
- The preview is the task's fields, editable; a field changed by hand stays while the line changes. Enter saves when nothing's missing, or goes to what is; Ctrl+Enter saves; Escape closes.
- chrono-node (2.10.4, MIT, no dependencies) and the parsers load the first time quick add opens, not with any page.

**Course colours:** blue, orange, teal, yellow, pink, green, violet, red: the dataviz validator's dark steps. Adjacent pairs pass on both surfaces; all eight together don't, so a colour is only ever a cue beside the short name. A new course takes the first colour no active course has.

## Part 2: timetable

Three ways in, one result:

- the IITH slot system: a course's slot letter and segments, turned into class times by the slot chart and into dates by the academic calendar (segment dates, holidays, exam weeks);
- times typed by hand, for labs, tutorials or anything odd;
- a timetable photo, read once in chat, not by Kernel.

## Part 3: Google

- The owner's calendar is on the **IITH Google account**, so IITH's admins may block outside apps from Calendar, Classroom and Gmail. Each is tried once before anything is built on it.
- The Google Cloud app goes to "In production": in testing mode, access expires every 7 days.
- Minimal scopes: manage only a "Kernel" calendar the app creates; read only free/busy from the main calendar; read Classroom on a schedule (not push).
- Login stays GitHub-only; Google is a connected account, and its keys stay server-side.
- No Claude API in version 1. Gmail later.

### Phase 0: the Google connection trial

Built 1 Jan 2027, before any calendar feature, to find out what the IITH account allows. It only reports; it syncs nothing.

- **Google Cloud:** a project owned by the owner's personal Gmail, External, "In production" without verification (in Testing, refresh tokens expire after 7 days); no logo, since a logo forces verification. APIs: Google Calendar and Google Classroom. One Web application client, its redirect URIs `https://kernel-asish.vercel.app/api/google/callback`, `https://cp-dashboard-mu.vercel.app/api/google/callback` and `http://localhost:3000/api/google/callback` (no wildcards, so not previews).
- **Four steps, each asked of Google on its own** (decision 1 of the trial's plan): Connect (`openid`, `email`), Kernel calendar (`calendar.app.created`), Free/busy (`calendar.freebusy`), Classroom (`classroom.courses.readonly`, `classroom.coursework.me.readonly`). Google's docs don't say whether one restricted service refuses a whole request, so asking together could hide three answers behind one block. Each request adds to earlier grants (`include_granted_scopes`), asks offline with the consent screen (a refresh token each time), and carries `openid email` so every answer names its account; a different account from the connected one is refused.
- **The flow:** state and a PKCE (S256) verifier in a 10-minute httpOnly, SameSite=Lax cookie; the callback (`/api/google/callback`, behind the owner's session) checks them, trades the code, reads the account from the ID token (issuer and audience checked), and goes back to /settings with how it went, in a one-minute httpOnly cookie only the callback sets (never in the address, where a link could put anyone's words on the page). If Google stops on its own page ("Access blocked … Error 400: admin_policy_enforced"), Kernel never hears back: the page then says the step is still waiting, and that page was the answer.
- **The token** (decision 2): sealed with AES-256-GCM (`GOOGLE_TOKEN_KEY`, 32 bytes) before it's stored, in `pl_google_connection`, one row that no signed-in role reads, the owner included; the page asks the server. Access tokens are refreshed for each run and never stored.
- **Off on previews** (decision 3): `GOOGLE_*` are set in Vercel for Production only (and, when wanted, in `.env.local` for localhost), and `readGoogleEnv` returns nothing on a preview anyway, since previews share the production database. There Run trial and Disconnect are both off, so a preview can't delete production's connection without revoking it.
- **Run trial:** the Kernel calendar (made once, its id kept and reused; a 15-minute test event tomorrow at 10:00, then deleted), 7 days of busy times on the main calendar (when, never what), and the active Classroom courses with up to 5 pieces of coursework from each of the first 3. Each check is **works**, **blocked** (HTTP 403 from the API, or `admin_policy_enforced` on refresh: Google said no), **error** (anything else: the API not being turned on in the project, and Google Calendar's usage limits, which also come as 403, included) or **not allowed** (the step isn't granted, so Google isn't asked), always with Google's status, reason and message. The last run is kept for the page.
- **Disconnect** revokes the grant at Google (`invalid_token` counts as done) and deletes the row even when Google doesn't confirm, then says to remove Kernel at myaccount.google.com/connections.
- **/privacy** is public (`PUBLIC_PATHS`), for the consent screen's privacy link.

### Round 1: the Classroom import and the Kernel calendar

Built 2 Jan 2027, on the trial's connection, with no new scopes (`classroom.courses.readonly`, `classroom.coursework.me.readonly`, `calendar.app.created`). The semester is IITH's Academic Calendar 2026-27, Jan–Apr 2027: classes from Mon 4 Jan, exams to 30 Apr (`lib/planner/semester.ts`, until part 2's academic calendar).

- **This semester's Classroom courses** (Classroom has no term, and keeps last semester's active): your Include or Skip first; then a month and year in the name or section ("MA 2120 - Sep 2026" is last semester's), this semester from the cut-off, 20 Nov 2026, to 30 Apr; then when Classroom made the course, on or after the cut-off. Settings shows each course's decision in words. Only coursework due from 4 Jan is imported, and none without a due date.
- **Courses** link to Kernel courses by the code in their name, section or heading (MA 2120 → MA2120). Without one, a course offers Link and Add as a course (code and name filled in); its coursework waits, remembered, and imports once it has one.
- **Coursework** becomes a deadline, source `classroom`: the kind from its title (else an assignment), Classroom's UTC due in India time (no time, Classroom's 23:59 UTC, or 23:59 India time is due 23:59 that day), and the Classroom link as notes. Each coursework id is remembered (`pl_classroom_work`) with what Classroom said: only Classroom's own later changes are copied, so your edits stay, and a task you delete is never made again. Turned in or returned: done; unsubmitted: open again, only if Classroom had marked it done.
- **The Kernel calendar** (the trial's): open deadlines, timed or all-day, and timed to-dos, due from 30 days ago. A quiz or exam starts at its time, for its estimate or an hour, and marks you busy; anything else is a 15-minute block ending at its due time; a whole-day task is all-day. The event carries the course (title and nearest Google colour), the Classroom link, and the task's id in a private property. Done or deleted in Kernel: the event goes.
- **Who owns what:** Google owns when and whether: moving an event sets the due time (a quiz's start, anything else's end, an all-day event's day); deleting it deletes the task, restorably. Kernel owns what: title, course, kind, notes, done; a title changed in Google is put back (by a patch of only those fields, so reminders or a location you add in Google stay). When both sides change the same thing since the last sync, the later change wins (Google's event time against the task's `updated_at`), a tie going to Kernel: an edit in Kernel after a delete in Google brings the event back; a move in Google after a delete in Kernel brings the task back. A calendar deleted in Google is made again, starting afresh, never deleting tasks. Events you add to the Kernel calendar yourself are left alone.
- **When:** pg_cron posts to `/api/sync/google` every 10 minutes (5 after the Codeforces sync), with the cron secret: it syncs the calendar each run (Google's sync token, or a full listing when it's run out) and imports Classroom every 2 hours, then the calendar, so new deadlines go straight on it. Every task save, tick, delete and restore pushes that task to its event after the reply (`after()`), reading the event first. Settings has Import now and Sync now. A 90-second lease keeps to one run at a time. It all runs only where Google is set up: never on previews.
- **Tables:** `pl_classroom_courses`, `pl_classroom_work` and `pl_calendar_events`, server-only as `pl_google_connection` is, which also keeps the sync token, the lease and the last runs.
