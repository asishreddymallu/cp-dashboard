# Kernel Fitness and Food spec

Jan 1, 2027. Fitness and Food is Kernel's third module, after Practice (`docs/SPEC.md`) and the Planner (`docs/PLANNER.md`): a website for now, with reminders coming later from the phone app. This file records what the code needs from the approved plan and what was built. UI rules are in `docs/DESIGN.md`.

## Shape

- **One user, India time.** Every day is an India-time date (UTC+5:30, no daylight saving), and weekdays are ISO: 1 is Monday, 7 Sunday, as Postgres's `extract(isodow …)` counts them.
- **Your own plan, not a diet.** There are no calories, no nutrition fields and no advice anywhere: a meal plan in your own words, targets you set yourself, and a checklist.
- **Access is every module's.** Signed out, nothing shows. The owner reads through RLS (`private.is_owner()`). Writes come only from server actions, after the owner check and zod validation, with the secret key as service_role.
- **Both start empty**, each with a friendly empty state and one way in.

## Decisions (the owner, 1 Jan 2027)

1. **Tables:** fitness tables start with `ft_` and food tables with `fd_`, under one sidebar group, "Fitness and Food", with Fitness and Food links.
2. **Targets:** a plain tick per day. A counter ("water 5 of 8") can come later as a new column, with no rework.
3. **Units:** kilograms only, to two decimals.
4. **Rest timer:** one short beep and a 200 ms vibration at zero, on by default, with a Sound switch.
5. **Today page:** the Today's workout and Meals cards sit beside Upcoming.
6. **Usual times:** a usual time for each training day and each meal is kept now, for the phone's reminders.
7. **Past workouts:** a workout can be logged or edited for any of the last 7 India-time days, picked on /fitness (today by default), so a forgotten workout isn't lost. Food checks are for today or yesterday only. The server enforces both: a database check can't use `now()`.

## Tables

Migrations `20270104100000_ft_fitness.sql` and `20270104200000_fd_food.sql`. They only add tables, with nothing seeded, and every table reads as owner-only.

| Table | Holds |
|---|---|
| `ft_exercises` | Each lift once (name unique among active, in any case); archived, not deleted, once it has history |
| `ft_workouts` | The split's workouts (Push, Pull); one can be on several days |
| `ft_workout_exercises` | A workout's exercises in order: target sets (1–10), reps (a count, or a low–high range), optional kg, rest (15 s–10 min, 90 s by default) |
| `ft_split_days` | A workout per ISO weekday, with an optional usual time; no row means a rest day |
| `ft_sessions` | A workout on an India-time day: open, done (with its finish time) or skipped; one per day and workout |
| `ft_sets` | Logged sets: reps, kg (null for bodyweight); unique by session, exercise and set number, so a double tap or a retry writes the same row |
| `fd_plan_meals` | A weekday's breakfast, lunch, snacks or dinner in your own words (up to 300 characters); no row means not planned |
| `fd_meal_times` | A meal's usual time |
| `fd_targets` | Your daily targets in order ("8 glasses of water"); archived, not deleted, once ticked |
| `fd_meal_checks` | A meal done or skipped on a day, with what the plan said then |
| `fd_target_checks` | A target ticked on a day |

## Fitness (/fitness: Today, Split, Progress)

- **Split:**
  - **The week:** Monday to Sunday, each a workout or Rest, with an optional usual time.
  - **Workouts:** each with its exercises in order, edited in place. Naming an exercise matches one of yours in any case, or adds it; a workout can't hold the same exercise twice, or more than 20.
  - **Exercises:** rename, archive, or delete one never logged and in no workout.
  - **Guards:** a workout on the week can't be archived or deleted ("Push is on Monday and Thursday: take it off the week first"), and one with sessions can only be archived.
- **Today:**
  - **Which day:** seven links, Today, Yesterday, then dates (`?day=`).
  - **What the day shows:** its sessions and the workout its weekday plans, or a rest day naming the next workout, or the empty state. "Do another workout" starts any other.
  - **Logging sets:** each exercise shows its target and last time's sets, then one row per set, reps and kg filled in from the same set last time, else the target. Only the page's next set has the accent Log button.
  - **Changing sets:** a logged set can be edited or deleted; "Add a set" goes past the target.
  - **Finish** sums up the workout: time (only when it was logged on its own day), sets, kg volume counting up, and any new bests. A day with nothing logged can be skipped, with Undo.
- **Rest timer** (today only, not while filling in a past day):
  - **Start:** pressing Log starts it, for that exercise's rest.
  - **The bar:** pinned to the bottom, with −15 s, +15 s, Skip and Sound.
  - **Keeping time:** it counts from a stored end time, never by subtracting ticks, and lives in sessionStorage, so a throttled tab, a reload or a trip to Today and back keeps it right.
  - **At zero:** one beep (Web Audio) and a vibration, only when zero has just been reached. The overtime then counts up for 10 minutes. The tab's title shows "1:23 · Rest", and the screen is kept awake while a workout is open, where the browser allows.
  - **After the last set** of the workout, no timer starts; focus goes to Finish.
- **Progress:**
  - **Estimated 1RM:** Epley's formula, weight × (1 + reps / 30), for 1 to 12 reps, a single being its own. It's the most cited formula and defined for every rep count (Brzycki's divides by zero at 37 reps). The two agree at 10 reps and stay within 4% of each other from 1 to 12.
  - **Best set:** the highest estimate; a tie goes to the heavier weight, then the earlier set. A lift with no weighted sets ranks by reps.
  - **Volume:** reps × kg over weighted sets.
  - **Change over 4 weeks:** the latest session's best estimate against the last session at least 28 days before it.
  - **A new best** beats every earlier set of the lift. Sets are ordered by their session's day, then set number, since a session can be filled in later.
  - **Charts:** one lift's estimate and volume per session, as two small charts (never two scales on one), with every session listed under them.

## Food (/food: Today, Plan)

- **Plan:**
  - **The week:** each weekday's four meals, edited a day at a time; a blank meal isn't planned.
  - **Daily targets:** reword, reorder, archive, or delete one never ticked; at most 20 active.
  - **Usual times:** one per meal.
- **Today:**
  - **Meals:** each planned meal has Done and Skipped toggles; press the pressed one again to clear it. A check keeps that day's plan text, so the day reads the same after the plan changes.
  - **Targets:** each is a tick.
  - **Saving:** the state shows at once and saves behind; a refused save shows what was saved, and why.
  - **Which day:** Yesterday stays open, for a dinner ticked the next morning.

## Today page

The second row's right column, beside Upcoming, holds two cards:
- **Today's workout:** the day's exercises with the sets logged so far, how it went, or a rest day. It links to /fitness.
- **Meals:** the same checklist as /food.

Each card has its own Suspense and skeleton, and a failed read stays inside its card.

## For the phone app's reminders (not built)

- **Everything a reminder needs is one small owner read for the India day:**
  - the split day's `usual_time` and that day's session state (done, skipped or open);
  - the meal times, the weekday's plan, and the day's meal and target checks.
- **Reminders then stay simple:** "at 18:00 if there's no done or skipped session for Push today", or "at 13:00 if lunch is planned and not checked".
- **The change functions take their dependencies as input,** so owner-checked API routes for the phone can reuse them as they are. No notification tables, device tokens or schedules exist yet.
