# Kernel Money spec

Jan 1, 2027. Money is Kernel's fourth module, after Practice (`docs/SPEC.md`), the Planner (`docs/PLANNER.md`) and Fitness and Food (`docs/FITNESS-FOOD.md`). Round 1, built here, is **Spending** (it replaces the planned "Ledger" app) and the **Family loan**. Round 2, **Investments**, is built too (see its section). This file records the approved plans and what was built in each round. UI rules are in `docs/DESIGN.md`.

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

## Round 2: Investments (built 2 Jan 2027)

You log each buy and sell of NSE stocks and ETFs, and splits, bonus issues and dividends. Kernel fetches prices on a schedule and shows each holding's value, profit and loss, the allocation, the value over time and the annual return. **Tracking only:** Kernel places no orders and gives no advice.

### Decisions (the owner, 2 Jan 2027)

1. **First in, first out.** India's tax rules sell demat shares oldest first, and brokers' statements (ICICI Direct's too) do the same, so Kernel's realised profit and average cost match them. A buy's charges add to its cost; a sell's come off what it brought in.
2. **Dividends stay in Investments.** They count in the returns, never as income in Spending's "Left".
3. **Trades go in quick entry**, as a sixth tab, Trade (no new shortcut), and on the Investments page's Log trade button.
4. **The annual return** is XIRR once the first buy is 90 days old; before that, the simple return, labelled "Return so far".
5. **No new dependencies.** Recharts draws the chart; fflate, already here, unzips NSE's files.
6. **The symbol lists load on the first run after a deploy**, whatever the hour, so trades can be logged at once.

### Price sources (tested 2 Jan 2027, from a Vercel function in `bom1`)

| Source | From Vercel `bom1` | Use |
|---|---|---|
| NSE's daily price file (bhavcopy), `nsearchives.nseindia.com` | 200, three runs | **Primary:** each trading day's official close. Published at about 16:35; a day with no file had no trading. Since 8 July 2024 the "UDiFF" zip, before it the older `cmDDMONYYYYbhav.csv.zip`: Kernel reads both |
| NSE's symbol lists (`EQUITY_L.csv`, `eq_etfseclist.csv`) | 200 | What a trade's symbol is checked against: about 2,670 stocks and 370 ETFs |
| Yahoo's chart endpoint (`query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS`) | 200 with any user agent; 40 symbols back to back all 200 in 5.1 s | **Fallback**, and prices during the day. Unofficial and undocumented: it can change or refuse without notice |
| NSE's website and live quote API | 403 | Refuses cloud servers: not used |

Yahoo's closes matched NSE's to the paisa (RELIANCE 1230.70, NIFTYBEES 289.26, TCS 2506.00). From this machine Yahoo answered 429 to browser and curl user agents, and 200 to Kernel's own. `GET /api/probe/prices` (owner only) checks both sources answer from where it runs.

**Stage 2 (optional, not built):** ICICI Direct's Breeze API (live prices and demat holdings, read-only, with a daily session token). The closes and quotes tables take `breeze` as a source, and the run's price reading is one small module (`lib/money/invest/yahoo.ts`) a Breeze reader can sit beside.

### Tables

Migration `20270106100000_mn_investments.sql`: owner-read, service_role-written, nothing seeded but the price run's one state row.

| Table | Holds |
|---|---|
| `mn_symbols` | NSE's lists: symbol, ISIN, name, stock or ETF, series, still listed. A symbol that leaves the lists stays, unlisted; renaming one carries its trades and prices with it |
| `mn_trades` | A buy or sell: id made where it's typed, day, symbol, whole shares (1 to 1 crore), price of one in paise (to ₹10 lakh), charges (to ₹1 lakh), note, and the family-loan borrowing that paid for a buy |
| `mn_corporate_actions` | A split (every `per_held` become `new_shares`: 1 → 5, or 10 → 1) or bonus issue (`new_shares` more for every `per_held`), from its ex-date; one of each kind per symbol per day |
| `mn_dividends` | Symbol, day, amount, note |
| `mn_closes` | Each trading day's close per symbol, as traded (never adjusted for later splits), from NSE, Yahoo or later Breeze |
| `mn_quotes` | The latest price during market hours, with the previous close and when it traded |
| `mn_market_days` | Each day NSE's file was looked for: open, or shut |
| `mn_price_state` | The run's lease, the last run and its error, the last that went through, and when the symbol lists were read |

**The server enforces** (`lib/money/invest/change.ts`): a symbol NSE lists; no future days; after any change (a trade saved or deleted, a split or bonus added or removed), no sell of more shares than were held that day; a buy's loan is an investing borrowing, and that borrowing can't become "other" or be deleted while a buy names it.

### The numbers

- **Lots** (`lib/money/invest/lots.ts`): each buy is a lot. A sell takes the oldest shares first, and its share of each lot's cost in whole paise (exact past 2^53), so the paise always add up. Within a day, splits and bonuses come first (the ex-date opens the day), then buys, then sells.
- **Splits** scale every lot's shares, keeping its cost and day. **Bonus issues** add a lot that cost nothing, dated the ex-date, after the lots held, as tax counts them. The company allots on the whole holding, so the total is rounded down once and shared over the lots by largest remainder; a fraction is paid in cash (log it as a dividend). A lot a consolidation leaves with no whole share books its cost as a loss until that cash is logged.
- **Charges paid:** all time, and in the financial year today falls in (April to March, "FY 2026–27"). Each lot keeps its buy's charges on the shares it still holds, and a sell takes its share of them as it does of the cost, so each holding shows the charges on its shares still held, first in first out.
- **Average cost** is the cost of the shares held over their number. **P&L** is value less that cost; **booked** profit is the sells'. A holding with no price yet counts at its cost, and says so.
- **Today's change** is the move from the previous close on the shares held through the day, plus each share bought that day from its own price and each sold up to its sale price; when the market's shut it's the last trading day's, labelled "On Fri 1 Jan". On a split's or bonus's ex-date, NSE's previous close is scaled to the new share count (Yahoo's comes adjusted).
- **Value over time** is each trading day's shares at that day's close (the last one before when a symbol didn't trade), and today's at the latest prices, beside what the shares held cost.
- **The loan's money:** the shares still held from buys a borrowing paid for (bonus shares keep their lot's loan), at cost and at today's prices.

### Prices on a schedule (`/api/sync/prices`)

pg_cron posts every 15 minutes (at :07, :22, :37 and :52, clear of the other syncs) with the cron secret; the route's address lives in Vault as `invest_prices_url`. A 90-second lease keeps one run at a time. What's due, by India time (`lib/money/invest/schedule.ts`):

- **Every run:** NSE's symbol lists when they were never read (so the first run after a deploy) or are a week old; then up to 8 earlier days' files still missing, a second apart, newest first, from each symbol's first trade. A day read before a trade in a symbol was logged for it is read again once. A day whose file fails is passed over (the older ones still come), two failures in a row leave the rest for the next run, and an earlier day's failure never makes today's prices stale.
- **Weekdays 09:15–15:45:** Yahoo's price of each holding, at most 50, stopping at a 429.
- **15:45–16:30:** Yahoo's close, until NSE's is out.
- **From 16:30:** NSE's file for the day, until it's read. None by 23:00 and no close from Yahoo either: the market was shut.

Every logged buy also fetches its symbol's price once the reply has gone, so a new holding never waits for the next run. **"As of"** shows on every price; a **warning** shows when the last run failed (with its error), when none has gone through for 45 minutes, or when none ever has.

### Pages

- **Investments (`/investments`)**, under Money: the price status, Download everything and **Log trade**; the tiles (the sixth is this financial year's charges paid, with all time's in the line under them); every holding, with the charges on its shares still held; Allocation beside Value over time; Trades; Dividends beside Splits and bonus issues. Every row edits in place and deletes with Undo.
- **Today:** an **Investments** card under Spending: the value, the day's change and P&L, and a warning when prices may be out of date.
- **Family loan:** beside Outstanding, what the loan's investments are worth now and what they cost.
- **Excel download:** a fifth sheet, **Investments**: the period's trades (Date, Symbol, Name, Type, Shares, Price, Charges, Amount, Paid with), dividends and splits or bonuses by day, a "Charges paid" row totalling the period's charges, then the holdings at the period's end, each with the charges on the shares still held: at the latest prices for a period that runs to today, otherwise at each symbol's last close on or before its last day.

### Known limits

- **Weekend sessions:** NSE's rare Saturday or Sunday sessions get no prices, as the schedule runs on weekdays.
- **A day recorded as shut** (no file by 23:00, or a 404 for an earlier day) isn't looked at again.
- **Undo** puts a deleted trade back in its place among the day's; a trade whose day or price is edited keeps its place too.
