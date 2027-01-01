# Kernel Money spec

Jan 1, 2027. Money is Kernel's fourth module, after Practice (`docs/SPEC.md`), the Planner (`docs/PLANNER.md`) and Fitness and Food (`docs/FITNESS-FOOD.md`). Round 1, built here, is **Spending** (it replaces the planned "Ledger" app) and the **Family loan**. Round 2 is **Investments**, right after round 1 merges. This file records the approved plan, what was built, and what round 2 will need. UI rules are in `docs/DESIGN.md`.

## Shape

- **One user, India time.** Every day is an India-time date (UTC+5:30, no daylight saving). A month is the month of that date.
- **Rupees, exactly.** Amounts are integer **paise** in `bigint` columns: ₹12.50 is 1250. Text like "12.5" becomes paise by reading its digits (`lib/money/amount.ts`), never through a float, and paise become "₹12.50" by integer division. One row holds 1 paise to ₹10 lakh.
- **Access is every module's.** Signed out, nothing shows. The owner reads through RLS (`private.is_owner()`). Writes come only from server actions, after the owner check and zod validation, with the secret key as service_role.
- **Starting fresh.** There is no import: Money starts empty on 1 Jan 2027, and earlier months don't exist in it.
- **Shaped for the phone app's quick entry.** The line parser, the tagger and the change functions are plain functions that take their dependencies as input, one owner read gives quick entry all it needs, and row ids are made where a row is typed, so a retry or an offline queue writes each row once.

## Decisions (the owner, 1 Jan 2027)

1. **Tables** start with `mn_`, under one sidebar group, "Money", with Spending and Family loan links.
2. **Father's expenses** (like the mess bill) are their own small stat: never counted in your spending, and never in "Left".
3. **No Excel import.** Instead, an **Excel download** (.xlsx) of a month, a year, or everything.
4. **fflate 0.8.4** zips the .xlsx (MIT, no dependencies of its own); Kernel writes the spreadsheet's XML itself.
5. **Shortcut `m`** opens quick entry, with `q`'s rules: not while typing in a field, with no modifier, and not over another dialog.
6. **Colours:** Kernel's design system, with amber still the one action accent. DESIGN.md's Avoid list rules out purple-and-black neon, so the purple nod is the Want chip in `course-violet`. Need is `warn` yellow, as the old Ledger had it, and Father is neutral. Each chip always carries its word.

## Tables

Migration `20270105100000_mn_money.sql`. It only adds tables, with nothing seeded, and every table reads as owner-only.

| Table | Holds |
|---|---|
| `mn_categories` | A category name (1 to 40 characters), unique ignoring case only, so Food, Dinner and Drink stay three. One with expenses can't be deleted: merge it instead |
| `mn_spends` | An expense: day, paise, remarks (1 to 120 characters), kind (need, want or father), an optional category, and who chose it (`you`, or the tagger's `guess` that was kept) |
| `mn_credits` | Money in, with its reason; `repays_id` names the expense a friend's repayment is for. An expense with repayments can't be deleted |
| `mn_allowances` | The allowance from your parents: day, paise, optional note |
| `mn_family_loan` | A loan movement: borrowed or repaid, day, paise, optional note; a borrowing has a purpose (investing or other), a repayment has none |
| `mn_merge_categories(from, into)` | Moves one category's expenses to another and deletes the first, in one transaction. Only service_role can run it |

**The server enforces** what a check can't (`lib/money/change.ts`):
- no future days, as a check can't use `now()`;
- a Father expense can't be repaid, and a repaid expense can't become Father's;
- repayments on an expense can't add up to more than it, and an expense can't be edited below what was repaid;
- the family loan can't be repaid past what's owed, and a borrowing the repayments need can't be deleted.

## The numbers (`lib/money/stats.ts`)

- **My spending** is Need and Want, less what friends repaid against those expenses. A repayment counts in the expense's month, whenever it came: a ₹1000 Zing dinner with ₹500 repaid is ₹500 of that month's spending.
- **Father** is summed apart.
- **Credits** are money in that repays no expense.
- **Left** = the month's allowance + its credits − my spending. Nothing carries forward, and a negative Left shows as "Over by ₹320" with an icon.
- **Outstanding** (the family loan) = all borrowed − all repaid.
- The ledger is small (a few thousand rows a year), so pages read it whole, a thousand rows a request (`lib/money/load.ts`), and work out what they show from it.

## Quick entry (`m`, or a Log button)

- **Tabs:** Spend, Credit, Allowance, Borrowed, Repaid. One line, a preview, the day (today by default, no later), then **Log**.
- **The line (`lib/money/parse.ts`):**
  - A number starts an expense, and the words after it are what it was: `50 ice cream hall 2 canteen` is ₹50 "ice cream hall" and ₹2 "canteen".
  - A line with one amount may put it last (`canteen 50`).
  - Amounts may have ₹, "rs", "/-", Indian or Western grouping and up to 2 decimals.
  - Words with digits in them ("2pc") stay words. A bare number in the words starts a new expense: the preview shows the split before Log.
  - At most 20 expenses a line.
  - Credits, the allowance and the loan take one amount; a credit's leading "for" is dropped (`500 for movie ticket`).
- **Need / Want / Father:** one switch for the line, and each expense's own when there are several. With focus in the switch, N, W or F picks.
- **Categories (`lib/money/tagger.ts`)**, learned from your own expenses only:
  - Remarks you've used before take the category they had most. Your own choices count three times a kept guess, and the newest wins a tie.
  - Otherwise each known word votes by its share, and a category wins with at least half the vote and a clear lead. Otherwise there's no guess.
  - Typing a category, or changing one later, saves it as yours, so a correction teaches the tagger. Similar categories are never folded together.
  - Typing a new name adds the category.
- **Credits** can name the expense they repay, from your Need and Want expenses of the last 90 days that still have something left to repay; the reason's words suggest one ("Link it").
- **Borrowed** asks whether it's for investing or other.

## Pages

- **Spending (`/spending`)**: the year (`?year=`), with its numbers as tiles, the twelve months as cards (spent, left or over, Father's; months to come muted), spending by category, **Download (year)**, **Download everything**, and **Log spending** (the accent button).
- **A month (`/spending/2027-01`)**:
  - its tiles, and what friends repaid;
  - the expenses by day with each day's total, each edited in place or deleted with an 8-second Undo; an untagged filter (`?untagged=1`);
  - the credits (the month's, and later repayments of its expenses), the allowance, and spending by category;
  - **Download (.xlsx)**.
- **Categories (`/spending/categories`)**: rename, merge into another, or delete one with no expenses.
- **Family loan (`/family-loan`)**: the outstanding amount as the page's one big figure, with borrowed, repaid and how much was for investing; each month's allowance, spent, borrowed and repaid; every movement, edited in place or deleted with Undo.
- **Today**: a **Spending** card under Meals: what's left this month, today's expenses, and Log spending.

## Excel download (`/api/money/export`)

`?month=2027-01`, `?year=2027` or `?all=1`; owner only, never cached. Files are named `kernel-money-2027-01.xlsx`, `kernel-money-2027.xlsx` and `kernel-money-all-<today>.xlsx`. Each row belongs by its own day.

| Sheet | Columns |
|---|---|
| Spending | Date, Category, Need/Want/Father, Remarks, Amount (the old monthly sheets' columns, in their order) |
| Credits | Date, Reason, Amount, Repays (the expense and its day) |
| Allowance | Date, Amount, Note |
| Family loan | Date, Borrowed, Repaid, Purpose, Note, Outstanding (running, after a "Brought forward" row when earlier movements count) |

**What makes it open cleanly** (`lib/money/xlsx.ts`):
- only the parts every reader needs, with text as shared strings;
- dates as real dates (serial days, formatted `d mmm yyyy`);
- amounts as real numbers written from exact decimal text (formatted `"₹"#,##0.00`);
- a bold, frozen header row and set column widths.

## Round 2: Investments (next; not built)

Round 2 starts right after round 1 merges, with its own plan.

- **What it does:** you log each buy and sell of NSE stocks and ETFs (date, quantity, price). Kernel fetches current prices on a schedule and shows each holding's value, profit and loss, the allocation, and returns over time.
- **Tracking only:** no orders and no advice.
- **Prices, stage 1:** a free price source, to be researched and tested in round 2's plan.
- **Prices, stage 2 (optional):** ICICI Direct's Breeze API.
- **Round 1's hook:** a family-loan borrowing with purpose `investing` is where a loan links to the investments it paid for. Round 2 adds that link (an `investment_id`, or a table of links) with no rework of round 1.
