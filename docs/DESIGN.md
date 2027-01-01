# Kernel design system

Approved 25 Dec 2026. Source mockups: `docs/design/today.mockup.html` and
`docs/design/workspace.mockup.html` (exported from the Claude design canvas;
they use a canvas runtime, so read them for layout, spacing and styles, not as
code to copy). All numbers and problem names in the mockups are placeholders.

The look: a quiet near-black workspace for long practice sessions. One amber
accent for actions and timers. Verdicts always carry a word or icon as well as
a colour. Code and numbers in a monospace font with slashed zeros.

## Colour tokens

| Token | Hex | Use |
| --- | --- | --- |
| `bg` | `#101113` | Page background |
| `bg-editor` | `#0C0D0F` | Code editor surface |
| `surface` | `#17181B` | Inputs, sample boxes, selects |
| `surface-hover` | `#1C1D21` | Row hover |
| `surface-active` | `#1F2024` | Active nav item, active tab |
| `track` | `#24262A` | Progress bar track |
| `border` | `#26282C` | Card and section borders |
| `border-subtle` | `#1F2024` | Dividers between rows |
| `border-strong` | `#34363B` | Secondary button and chip outlines |
| `text` | `#ECEAE5` | Primary text |
| `text-soft` | `#C9C7C1` | Secondary body text |
| `text-muted` | `#A8A6A0` | Labels, meta lines (passes 4.5:1 on `bg`) |
| `accent` | `#F0A23B` | Primary buttons, timers, "next contest" label |
| `accent-ink` | `#1A1206` | Text on accent buttons |
| `accent-bg` | `#1A1610` | Contest banner and pending-verdict bar background |
| `accent-border` | `#5A4220` | Contest banner border |
| `ok` | `#6CC28A` | Accepted, passed (border `#3E7F49`) |
| `bad` | `#F07A5F` | Wrong answer, failed (border `#8A4433`) |
| `warn` | `#C9A257` | Middling values in bars |
| `heat-0` … `heat-4` | `track`, then `ok` mixed into `track` at 48, 65, 83 and 100% (OKLab); `heat-1` is 3.19:1 on `bg` | Activity heatmap: no Accepted, then 1, 2–3, 4–5 and 6+ in a day |

Never use colour alone for meaning: pair `ok`/`bad` with a word and an icon.

## Codeforces rating colours (chips and rating numbers)

| Rating | Rank | Text | Chip border |
| --- | --- | --- | --- |
| < 1200 | Newbie | `#A8A6A0` | `#34363B` |
| 1200–1399 | Pupil | `#6CC28A` | `#3E7F49` |
| 1400–1599 | Specialist | `#3CC4B8` | `#2A8F86` |
| 1600–1899 | Expert | `#8FA6FF` | `#3B5FCC` |
| 1900–2099 | Candidate Master | `#C99AE6` | `#7A4E99` |
| 2100–2399 | Master | `#FFB25C` | `#8A5A22` |
| 2400+ | Grandmaster and above | `#FF6B6B` | `#8A3434` |

Rating chips: monospace number, 12 px, padding 3px 8px, radius 6 px, 1 px border, no fill.

## Type

- UI: **IBM Plex Sans** 400/500/600. Body 14 px; meta lines 12–13 px; section titles 16 px/600; page title 30 px/600, letter-spacing -0.01em.
- Code and numbers: **JetBrains Mono** 400/600 with `font-feature-settings: 'zero' 1` (slashed zero) and ligatures OFF (`font-variant-ligatures: none; font-feature-settings: 'liga' 0, 'calt' 0`) so `<=` and `>=` stay as typed.
- Uppercase labels ("NEXT CONTEST", "STATEMENT"): 12 px/600, letter-spacing 0.06em.
- Syntax colours: keyword `#E0A869`, type `#7FB7D9`, number `#D98E73`, string `#9CC98A`, comment and line numbers `#7A7872`.

## Spacing, radii, layout

- Spacing steps: 4, 8, 12, 16, 20, 24, 32, 40. Page padding 32px 40px; gap between sections 24 px.
- Radii: cards and banners 12 px; buttons, inputs, nav items 8–10 px; chips 6 px.
- Borders 1 px; no shadows, no gradients.
- App shell: sidebar 200–232 px with a right border, main content max-width 1240 px. At phone width the sidebar stacks above the content.
- Sidebar (Kernel, 31 Dec 2026): the mark and "Kernel", then one group per module, 16 px apart. Each group is an uppercase label (12 px/600, 0.06em, `text-muted`) over its links, the label on the links' text edge (both 12 px in) and naming their list for screen readers. Practice holds Today, Problems, Contests and Analytics; Planner holds Tasks, Courses, Exams and Settings; Fitness and Food holds Fitness and Food. At phone width each label sits above its row of links.
- Today page: header (title + 3 stat tiles), contest banner (or the live panel while a round you're in runs), the Last round card for 3 days after one, then two rows split about 3:2 (upsolve queue | Due soon over today's picks; upcoming | Today's workout over Meals). Due soon leads the right column because a missed deadline costs more than a missed pick.
- Workspace: top bar (back, problem id + name + rating chip + tags/limits, language select, Run samples, Submit), statement pane about 40% (max 600 px), editor about 60% with a tests panel underneath (tabs: Samples, Custom input, Submissions) and a verdict bar at the bottom.
  - It has no sidebar: the workspace gets the whole screen, and Back returns to Problems. The statement pane and the tests panel scroll on their own; the page doesn't.
  - Submit is the page's accent button and Run samples the secondary one (milestone 6).
  - At phone width: statement, then the editor (70% of the screen's height), then tests. The language select drops its label, Run samples and Submit drop their shortcut hints, and the gaps and padding tighten a little, so all three fit on one row.

## Components

- **Stat tile:** 1 px border, radius 10, padding 10px 16px, 12 px muted label over a 20 px/600 mono value.
- **Card / section:** 1 px `border`, radius 12, header row 16px 20px with a bottom border.
- **List row:** padding 14px 20px, divider `border-subtle`, hover `surface-hover`; id column 76 px mono muted, no wrapping.
- **Primary button:** `accent` fill, `accent-ink` text, 600, height 40–44 px, radius 10, no border.
- **Secondary button:** transparent or `surface`, 1 px `border-strong`, `text`, height 36–40 px.
- **Off button** (can't be used here, such as the Google buttons on a preview, or a step waiting for Connect): the secondary outline, `text-muted`, no fill and no hover, a not-allowed cursor, whatever the button is when on; never the accent. A busy button is different: it keeps its look, with a wait cursor.
- **Verdict chip:** 1 px coloured border, coloured 600 text, a check or cross icon, optional mono timing in muted. A neutral chip (`border-strong`, `text-soft`, words only) is for results with nothing to judge: "Sample 3 not run", "Custom input ran", "Testing".
- **Verdict bar** (milestone 6), under the tests panel and outside its scroll:
  - Pending: `accent-bg` background, amber spinner arc, "Waiting for verdict" in accent, the explanation in muted, and the watched handle at the end. Then "In queue" and "Testing on test N", with a link to the submission.
  - The verdict: a verdict chip (the check draws itself on Accepted), mono time · memory, "Marked solved." when saved, and the link.
  - A neutral "Stopped checking" chip comes with a secondary Check again button. One polite live region speaks each step once, not every test.
  - States overlap rather than swap: the accent background fades, the spinner fades out as the verdict chip fades in, and new words blur in. When the browser blocks the submit tab, the bar's "Open the submit page" link takes focus.
  - On GitHub and the upsolve queue (milestone 6b): while waiting, the mockup's muted "On Accepted: saved to GitHub, cleared from upsolve"; after an Accepted, "Saving to GitHub…", then a **Saved to GitHub ↗** link to the commit and "· cleared from upsolve" when it was on the queue. When the code isn't on GitHub yet, the reason in muted with a secondary Retry button. When checking stops while the submission is still being judged, "Your code is kept: if it's Accepted, the next sync saves it to GitHub." The live region says each step once: the verdict, then where the code went.
- **Upsolve queue card** (Today, milestone 6b): "Upsolve queue" with the count in mono muted, "Tried, not solved yet" at the right. List rows as above: id, then the name over a muted "3 days ago · 2 wrong attempts" (from milestone 7, a round's problem starts with the round's name: "Hello 2027 · 2 days ago · not submitted"), the rating chip, a secondary **Solve** button and a muted cross icon button to dismiss (36 px). Rows stagger in 30 ms apart; a dismissed row fades out in 150 ms, and "Dismissed 2227A until your next wrong attempt." with Undo shows under the list for five seconds and takes focus. At phone width the rating chip moves up beside the name.
- **Contest banner** (Today, milestone 7): `accent-bg`, 1 px `accent-border`, radius 12, padding 18px 20px. The uppercase accent label ("Next contest · Codeforces", "Running now · Codeforces"), the round's name at 18 px/600, and a muted line: "Today, 20:05 IST · Div. 2 · CF rules · 2 h · You aren't registered yet". At the right, "Starts in" or "Ends in" over a 28 px/600 accent mono countdown that ticks every second, then one action: the primary **Register on Codeforces**, a secondary "Registered: see it on Codeforces" link, or **Open contest view** for a round that's running. The page refreshes when the countdown reaches zero.
- **Live panel** (Today, milestone 7): the banner's place and look while a round you're in runs. "You're in · Codeforces", the name, "Rank 812 · CF rules · 2 h", the time left, the primary **Open contest view**, then a row of 36 px problem chips: the mono letter and a sign (✓ solved or on pretests in `ok`, −2 in `bad` for wrong attempts, ✗ in `bad` when every try failed on test 1, … while testing), with the status in words for screen readers. "Updated 2 min ago" sits under them.
- **Contest view** (`/contests/<id>`, milestone 7): a header like the banner (the round, its start in IST and rules, the time left, a secondary **On Codeforces**), then two cards. Problems: list rows of letter, name, the points in mono muted, a verdict chip ("Accepted", "Pretests passed · 1 wrong", "2 wrong", "failed test 1", "2 wrong · failed test 1", a neutral "Testing", or muted "Not tried"; a failure on test 1 isn't a wrong attempt, as Codeforces doesn't count it) and a secondary **Open**. Then **Your friends' standings**.
- **Friends standings** (milestone 7): a compact table, 14 px, rows divided by `border-subtle`. Columns: # (named "Place in the official standings" for screen readers and as a tooltip) in mono muted, the handle in its rank colour with a muted "(you)" (your row on `surface-hover`), points in mono, Penalty under ICPC rules, then one column per problem. A cell shows the points (CF rules) or + / +2 (ICPC) in `ok`, or −3 in `bad`, with the solve time (h:mm, 12 px muted) under it. A result still on pretests has a dotted underline. Each cell has a label for screen readers ("A: 496 points at 0:04, on pretests"). At phone width each line stacks: rank, handle and points, then "A 496 B −2" (* marks pretests), so nothing scrolls sideways. Above it, "Updated 2 min ago" while the round's results come in, "Read 3 h ago, after the system tests · read once more 2 days after the round" after that, and "Final standings, read 2 d ago" once that last read is done; under it, a muted note on where friends come from and that unofficial participants don't show.
- **Last round card** (Today, milestone 7): for 3 days after a round you took part in. The name over a muted "Rank 3876 · 3 solved · 1493 → 1470 (−23) · rated at rank 4574", the change in `ok` or `bad` with its sign (or "rating change not published yet"). The rank is the place in the official standings, the friends table's number; "rated at rank N" shows only when the rank the rating change was worked out at differs, and "Rated rank N" stands in when no standings were read, a secondary **Open contest view**, then the final friends standings. /contests lists your recent rounds the same way, as contest rows.
- **Picks card** (Today, milestone 8): "Today's picks" with "2 of 4 done" at the right. Each pick is a row: the id in mono muted and the name in bold over a muted line on why ("dp at 1500: your weakest cell (3 of 5 solved)"), the rating chip at the right, the whole of it a link into the workspace. The stretch pick starts its line with a small accent "STRETCH". Under it, secondary **Skip** and **Not today** buttons (36 px tall, each telling a screen reader which problem it's for); a solved pick shows the Solved chip instead and its text goes muted; one hidden for today is a single muted line, "1700C hidden for today", with **Put back**. A failed change says why under the buttons. A link at the bottom goes to Problems ("All done: find more in Problems" once every pick is done).
- **Problem browser** (/problems, milestone 8): one card, "All problems", the match count at the right. A form on top: a search box with Apply, then status, round, rating from and rating to as four selects (two to a row on a phone), then a Tags disclosure holding a match select and the tag checkboxes with their problem counts. Under it a line saying what's shown ("Showing unsolved problems near your level (rated 1400–1700).", or the active filters) with **Clear filters**, and the sort links (Rating, Newest, Most solved: the one in use shows ↑ or ↓ and turns around when clicked). Rows are one link each: the id in mono, the name (it wraps), the first four tags and the solve count in muted text, the rating chip and your status (Solved or Tried chip, "Not tried" in muted words) at the right. Previous and Next with "Page 2 of 24" close the card.
- **Tag grid links** (/analytics, milestone 8): every cell, and every line of the Weakest list ("Practise"), links to the browser on that tag at that rating.
- **Round in the workspace** (milestone 7): while the problem's round runs, the heading adds a muted "Hello 2027 · 01:23:45 left" line, the time in accent.
- **Tag bar:** label and mono percentage on one line, 6 px bar underneath on `track`; colour by value (`bad` under 40%, `warn` 40–60%, `ok` above).
- **Course colours** (Planner): `course-blue #338ced`, `course-orange #e76624`, `course-teal #00a888`, `course-yellow #d28e05`, `course-pink #e24d8b`, `course-green #0aac23`, `course-violet #9887ef`, `course-red #eb6263`, in that order: the dataviz validator's dark steps (adjacent pairs pass on `bg` and `surface`, all clear 3:1). Never alone: a course is its **course tag**, a 10 px dot (hidden from screen readers) beside the short name in 600. The colour picker names each colour in words.
- **Course row** (/courses): the course tag, the name with the code in mono muted, then a muted line of what's set ("3 credits · Prof. Rao · Slot A · Segments 1–6 · Room A-117"), Edit and Archive (36 px secondary). Archived courses sit in their own card with Restore. The form opens at the top from the URL (?edit=new or ?edit=<id>): fields two to a row from `sm`, the colour as named swatches, Save as the page's accent button (Add course hides while it's open).
- **Task row** (/tasks, Due soon): a 36 px tick-off target holding a 16 px checkbox; the course tag and the title (600; struck through and muted once done); a muted line of kind, **Overdue** in `bad` with the warning icon (never colour alone), the due time ("Today, 23:59", "Fri 8 Jan", "Mon 3 Jan 2028" when another year), the room, the estimate ("1 h 30 min") and "Doing"; an exam with a part says "Mid-sem" or "End-sem" for its kind; Edit at the right. Ticked off, the row stays 5 s with "Done." and Undo (focused) before the list moves it.
- **Contest row** (/tasks, Due soon): a Codeforces round among the tasks. Where a task's checkbox sits, a muted mono "CF" (hidden from screen readers) keeps the names on one edge; the name (600); a muted line "Codeforces contest · Sat 9 Jan, 20:05–22:05" ("Running, ends 22:05" while it runs), then **Registered** in `ok` with a check (never colour alone) or an underlined **Register** link to Codeforces; a secondary **Skip** naming the round for screen readers. Skipped, it stays 5 s, struck through, with "Skipped." and Undo (focused).
- **Tasks page** (/tasks): a plain GET filter row (course, everything, deadlines, to-dos or contests, show done, Apply), then one card per section with its count: Overdue, Today, This week, Later, No date, and Done when asked. Add opens quick add and shows a `Q` key hint from `md`. Delete on the edit form leaves "Task deleted." with Undo (focused) for 8 s.
- **Due soon** (Today): "Due soon" with "2 overdue · next 7 days" (or "Next 7 days") at the right; task rows and contest rows (rounds starting within 7 days) in time order, at most 7, then a footer link "N more on Tasks" or "All tasks". With nothing due: a muted line and a secondary Add.
- **Quick add** (Planner): a modal dialog, at most 42 rem wide, on a 60% black backdrop. "Quick add" with a One line / Paste switch; the line field 44 px tall at 16 px; under it the task's fields as the preview, a field still needed for a deadline saying so in `warn` words, which its control is described by. A course the line named that you haven't added makes the course field span the row: "No course called CA" in `warn`, then a small "Add CA as a course" button that opens Code, Name and Short name (three columns from `sm`) with Add course and Cancel, all `type="button"`, and Enter there adding the course; Add (accent), Cancel, and a muted "Full form" link. Paste shows the dates found as pressable chips ("Fri 8 Jan, 23:59 “Friday, 8 January 2027, 11:59 PM”"). It comes in from 95% with a fade, 180 ms ease-out, and leaves in 140 ms; still with reduced motion. "Added Assignment 3." with a drawn check confirms at the bottom for 3 s.
- **Planner settings** (/settings, the Google trial): a "Google" card with "Trial: what IITH's Google account allows" at the right. Its top holds, when there are any: how the last step went ("Kernel calendar: allowed." with a drawn check in `ok`, or the meaning in `bad` with a cross and Google's code and description under it in mono), a step sent to Google that hasn't come back (`warn` triangle: an error page at Google is the answer), Google not being set up here (`warn` triangle, the variables by name), and the connected account ("Connected as … · iith.ac.in · since …", a `warn` line when it isn't an IITH account). Then the four steps as rows: label, what the step lets Kernel do in muted words, and at the right "Allowed" with a check in `ok`, or the step's button. Before connecting, **Connect Google** is the page's one accent button and the other steps show a small Allow, off, with "Connect first" under it; once connected, **Run trial** is the accent button, beside a secondary Disconnect that asks once ("Keep it" focused). A "Last trial" card ("Ran 2 Jan 2027, 10:00") lists each check: label, its result as a word beside an icon (Works in `ok` with a check, Blocked in `bad` with a cross, Error in `warn` with a triangle, Not allowed muted), Kernel's one-line summary, Google's error exactly in a bordered mono box, and what it found in muted lines.
- **Classroom card** (Planner settings, once connected): "Classroom" with "Coursework into Tasks, this semester only" at the right; a secondary **Import from Classroom now**, the last import in one muted line ("Last import 5 Jan 2027, 10:00: 3 Classroom courses, 2 this semester: 1 new deadline, …"), any course's problem with a `warn` triangle; then each active Classroom course as a row: its name (section muted), its Kernel course's tag and name or a muted "No Kernel course yet", the decision in words (this semester's with a check in `ok`, others muted), and small buttons: Include, Skip or Let the filter decide, and for this semester's without a course, a Kernel-course select with **Link**, and **Add as a course**, which opens Code, Name and Short name (three columns from `sm`) with "Add course and import".
- **Kernel calendar card**: "Kernel calendar" with "Two-way, every 10 minutes"; who owns what in one sentence, a secondary **Sync now**, and the last sync in one muted line ("3 sent to Google, 1 taken from Google, 0 taken off the calendar, …"). A second sentence says rounds are Kernel's (a move in Google is put back, a delete skips the round), and the last-sync line adds "Codeforces rounds: 2 sent, 0 taken off, 1 skipped after a delete in Google." Off on previews, as every Google button is. An imported task's row ends "From Classroom".
- **Codeforces contests card** (Planner settings): "Codeforces contests" with "In Tasks, Due soon and the Kernel calendar"; a muted sentence on what's in; the round types as a group of 36 px toggle buttons (`aria-pressed`; on: `accent-bg`, `accent-border` and an accent check beside the name); then each upcoming round as a row: its name and when (muted, right), "In the Planner: Div. 2 rounds are in by default" with a check in `ok` (or "Not in the Planner: …" muted), and one small button: Skip, Include or Let its type decide.
- **Exams** (/exams, round 2): the page header "Exams", then tabs Exams, Marks and CGPA (links with a 2 px accent underline on the current one, `aria-current`). Exams leads with the next quiz or exam in the contest banner's look ("Next · Prob", the title at 18 px/600, "Mid-sem · Wed 24 Feb, 09:00 · LHC 1 · 3 h", "Starts in" over a 28 px accent countdown; "Under way" and "Ends in" while it runs), then a card per course (the course tag and name; "2 ahead") of rows: the title, a muted "Mid-sem · Wed 24 Feb, 09:00 · LHC 1 · 3 h", "in" with a small ticking countdown, Edit (to the task form), and a Syllabus disclosure; past ones muted, newest first.
- **Marks** (/exams/marks): a card per active course (and archived ones with marks): "81.3% so far" at the right ("No weights yet" when marks have scores but no weights, "Nothing marked yet" with none); the total in words at 600 ("32.5 of 40 so far (81.3%) · 60% still to come") and a `warn` triangle line when the weights pass 100%; rows of the title over "24.5 / 30 · weight 30% · counts 24.5%" (or "Not marked yet"), Edit or Add mark opening Title, Score ("24.5/30 works"), Out of and Weight % in place with Save, Cancel and Delete; "Add a mark" at the foot.
- **CGPA** (/exams/cgpa): a bordered tile with "CGPA" over the number in 36 px mono 600 and a muted "Over 52 credits in 3 semesters; …"; "This semester" (credits and courses at the right): Target CGPA with the answer in words beside it (polite live region), courses without credits named with a link to Courses, then "Grades you expect" (a select per course) and the projected "SGPA 8.50 · CGPA after it 8.21"; a card per semester ("Semester 1 · Jul–Nov 2025", "SGPA 8.85 · 21 credits") of rows: the code in mono muted, the name over its credits (and "Additional: not in the CGPA" or "Not counted"), the letter at 600, Edit; at its foot Add a course, Paste from your grade card (a mono textarea with what it read and each unreadable line under it, `warn` triangles) and Delete semester, which asks once ("Keep it" focused); Add semester N; then Grade points, two columns of letter and points with Save beside a changed one.
- **Course form**: editing adds a red Delete at the right of the buttons, which asks once ("Delete DS? This can't be undone.", Keep it focused); refused, it says why under them ("This course has marks: delete them first.").
- **Section tabs** (Exams, Fitness, Food): under the page header, links with a 2 px accent underline on the current one (`aria-current`); one shared component.
- **Day picker** (/fitness): Today, Yesterday, then "Wed 30 Dec" back to 6 days ago, as 36 px links that wrap on a phone; the chosen one on `accent-bg` with `accent-border` (`aria-current="date"`). Food has the same look with Today and Yesterday only.
- **Workout card** (/fitness): the workout's name with "Planned · usually 18:00", "Extra workout", "Done" or "Skipped" at the right; then each exercise: its name at 600 with "4 × 8–10 · 60 kg · rest 2 min" muted at the right, "Last time, Thu 31 Dec: 60×10 · 60×9" muted with the sets in mono, then a row per set. A logged set: an `ok` check and "Set 1", "60 kg × 10" in mono, a "New best" chip (`ok` border, check drawn when just set), Edit and a 36 px cross. A set to log: "Set 2", reps and kg inputs (mono, centred, 44 px at phone width) filled in from last time, and Log: the accent button on the page's next set only, secondary on the rest. "Add a set" in small text. Under the exercises, Finish workout (secondary; focused after the last set), Skip today, Reopen, or "Skipped." with Undo (focused). A workout that can't be logged (skipped) shows no empty rows.
- **Finish summary**: an `ok` check (drawn when just finished) and "Done · 52 min · 24 sets · 8,420 kg" at 600, the numbers counting up in 280 ms when just finished; then "New best: Bench press 62.5 kg × 10 (estimated 1RM 83.3 kg)" lines in `text-soft`.
- **Rest bar** (/fitness, today only): sticky at the bottom (above the safe area), `accent-bg` with `accent-border`, radius 12, rising in as the verdict bar does. "Rest" over a 28 px accent mono countdown (`role="timer"`), "Next: Bench press · set 3 of 4" in `text-soft`, then −15 s, +15 s, Skip and Sound on/off (`aria-pressed`), 36 px (44 px at phone width). At zero: "Rest over" and the overtime "+0:12" in muted, Skip becomes Done, and a polite live region says "Rest over." once.
- **Split** (/fitness/split): a Week card (each weekday: name, a Rest-or-workout select, "Usually at" time, Save when changed, then a drawn "Saved"); a Workouts card (each workout: name at 600 over "On Monday and Thursday" muted, Rename, Archive, Delete asking once; its exercises as bordered rows of name over target with Edit, Up, Down (only where they go) and Remove; the exercise form in place: Exercise (suggests your exercises), Sets, Reps, kg, Rest); an Exercises card (Rename, Archive, Delete; archived ones in a collapsed "Archived (N)" with Restore). With no workouts, only the Workouts card, its Add workout the page's accent button.
- **Progress** (/fitness/progress): a Lifts card of links (name at 600 over "Best 60 kg × 10 · estimated 1RM 80.0 kg · last Mon 4 Jan", and "+2.5 kg in 4 weeks" in mono, `ok` or `bad` with its sign); a lift's card: its best in a sentence, two charts side by side from `md` (estimated 1RM as a 2 px line in `text` with 8 px ringed dots; volume as bars in `text-soft` with 4 px rounded tops and 2 px gaps; one measure each, no legend, tooltip cards as /analytics), the formula in a muted line, then every session: day in mono muted, the sets in mono, "1RM 80.0 kg · 1,080 kg". Then Recent workouts.
- **Food checklist** (/food, Today's Meals): a meal row is the meal at 500 with its usual time in mono muted, over its plan in `text-soft` ("Nothing planned" muted); at the right a group of two 36 px toggles, Done (pressed: `ok` border and text with a check) and Skipped (pressed: `surface-active`, `text-soft`, a dash); words always carry the state. A target row is a 36 px tick target holding a 16 px checkbox, then its words (500, `text-soft` once ticked, with a drawn `ok` check).
- **Food plan** (/food/plan): a Week card (each day: name at 600 over a two-column list of meal and plan, "—" muted for none; Edit opens four labelled textareas, two to a row from `sm`, and "Save Monday"); Daily targets (Reword, Up, Down, Archive, Delete; Add target; archived collapsed); Usual times (four time fields with Save when changed).
- **Today's workout and Meals cards** (Today): Today's workout: "Mon · Push" at the right, up to 7 rows of exercise over its target with "2/4" in mono (an `ok` check once all are in), then a footer with "2 more exercises · 1 more workout today" muted and a secondary Start workout, Continue or See workout; done: "Done · 52 min · 2 sets · 1,200 kg" with a check; skipped, a rest day (with the next workout) or no split: one line. Meals: "1 of 2 meals · 0 of 3 targets" at the right, the food checklist, and a small "Food" link.
- **Privacy** (/privacy, public): the login page's logo mark, "Privacy" at 30 px, a muted date line, then short sections (16 px semibold headings, `text-soft` body), at most 42 rem wide.

## Motion and interaction

Follow the "Website craft rules" in `CLAUDE.md`. In short: everything under
300 ms, ease-out, only transform and opacity; buttons scale to 0.97 when
pressed; skeleton loaders instead of blank states; on Accepted, a check-draw
animation and the solved count ticking up; respect `prefers-reduced-motion`.
In the workspace, the tests panel's tabs slide in from the side you moved
towards, sample verdicts settle in 30 ms apart, and all samples passing draws
the check. The verdict bar rises into place from scale 0.97 and 4 px below in
180 ms, and its states cross-fade in 150 to 180 ms.

Keyboard: Ctrl+Enter runs samples, Ctrl+Shift+Enter runs the custom input,
Ctrl+S saves the draft, Ctrl+Shift+S submits, Alt+1/2/3 pick the tests tab,
and Esc then Tab leaves the editor (Esc twice with Vim keys, since the first
leaves insert mode). Ctrl+Shift+S is Firefox's screenshot key: the workspace
takes it while it has focus, and Take Screenshot stays in the page's context
menu. A shortcut that switches the tests tab moves focus to that tab rather
than dropping it. Ctrl+K opens the command palette.

## Avoid

Purple-and-black neon, gradient washes or orbs, bento grids, three-card
feature rows, coloured left stripes on cards, emoji, icons on every line,
drop shadows, Inter/Geist as the only fonts.
