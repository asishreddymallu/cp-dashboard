-- Money, round 2 (docs/MONEY.md): Investments. Each buy and sell of an NSE
-- stock or ETF, splits and bonus issues, dividends, and the prices Kernel
-- fetches on a schedule: NSE's daily price file (the bhavcopy) for each
-- trading day's official close, and Yahoo's chart endpoint during market
-- hours and as the fallback. Tracking only: Kernel places no orders and
-- gives no advice. Holdings, average cost and profit are worked out from the
-- trades, first in first out, as brokers' statements and India's tax rules do.
--
-- Access is every module's: signed out nothing, the owner reads through RLS,
-- and only the server's secret key (service_role) writes: the owner's
-- changes after the owner check, prices from the scheduled run. Days are
-- India-time dates. Amounts are integer paise (₹1,230.70 is 123070).
--
-- The server enforces what a check can't: no future days, no selling more
-- than you held that day, and a buy funded by the family loan names an
-- investing borrowing.

-- NSE's lists of stocks (EQUITY_L.csv) and ETFs (eq_etfseclist.csv): what a
-- trade's symbol is checked against. Refreshed weekly; a symbol that leaves
-- the lists stays, marked unlisted, so its trades and prices keep it.
create table public.mn_symbols (
  symbol text primary key check (symbol ~ '^[A-Z0-9][A-Z0-9&_.-]{0,19}$'),
  isin text check (isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  name text not null check (char_length(name) between 1 and 200),
  kind text not null check (kind in ('equity', 'etf')),
  -- NSE's series (EQ, BE, …) for a stock; ETFs' list has none.
  series text check (char_length(series) between 1 and 4),
  listed boolean not null default true,
  refreshed_at timestamptz not null default now()
);

create index mn_symbols_isin on public.mn_symbols (isin);

-- A buy or a sell. Its id is made where it was typed, so a retry writes the
-- same row. Quantities are whole shares, as NSE trades them.
create table public.mn_trades (
  id uuid primary key,
  -- The India-time day of the trade.
  day date not null,
  -- A renamed symbol carries its trades with it.
  symbol text not null references public.mn_symbols (symbol) on update cascade on delete restrict,
  side text not null check (side in ('buy', 'sell')),
  quantity bigint not null check (quantity between 1 and 10000000),
  -- The price of one share, up to ₹10 lakh.
  price_paise bigint not null check (price_paise between 1 and 100000000),
  -- Brokerage and taxes: on a buy they add to its cost, on a sell they come
  -- off what it brought in.
  charges_paise bigint not null default 0 check (charges_paise between 0 and 10000000),
  note text check (char_length(note) between 1 and 120),
  -- The family-loan borrowing (purpose investing) that paid for a buy. The
  -- borrowing can't be deleted while a buy names it.
  loan_id uuid references public.mn_family_loan (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mn_trades_loan_on_buys check (loan_id is null or side = 'buy')
);

create index mn_trades_symbol_day on public.mn_trades (symbol, day);
create index mn_trades_day on public.mn_trades (day);
create index mn_trades_loan on public.mn_trades (loan_id);

-- A split or a bonus issue, entered by hand, from its ex-date on.
--   split: every `per_held` shares become `new_shares` (1 → 5, or 10 → 1
--          when shares are consolidated); each lot keeps its cost and date.
--   bonus: `new_shares` more for every `per_held` held (1 for every 2), a new
--          lot that cost nothing, dated the ex-date.
create table public.mn_corporate_actions (
  id uuid primary key,
  symbol text not null references public.mn_symbols (symbol) on update cascade on delete restrict,
  day date not null,
  kind text not null check (kind in ('split', 'bonus')),
  per_held integer not null check (per_held between 1 and 1000),
  new_shares integer not null check (new_shares between 1 and 1000),
  note text check (char_length(note) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mn_corporate_actions_split_changes check (kind <> 'split' or per_held <> new_shares),
  constraint mn_corporate_actions_once unique (symbol, day, kind)
);

-- A dividend received: income that counts in the returns, not in Spending.
create table public.mn_dividends (
  id uuid primary key,
  symbol text not null references public.mn_symbols (symbol) on update cascade on delete restrict,
  day date not null,
  amount_paise bigint not null check (amount_paise between 1 and 100000000),
  note text check (char_length(note) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index mn_dividends_symbol_day on public.mn_dividends (symbol, day);

-- Each trading day's close of the symbols you hold or held: NSE's official
-- close, or Yahoo's until NSE's file is out. The value over time is worked out
-- from these, with each day's own quantity, so closes stay as traded (never
-- adjusted for later splits).
create table public.mn_closes (
  symbol text not null references public.mn_symbols (symbol) on update cascade on delete cascade,
  day date not null,
  close_paise bigint not null check (close_paise between 1 and 100000000),
  -- breeze: ICICI Direct's API, a later optional stage.
  source text not null check (source in ('nse', 'yahoo', 'breeze')),
  fetched_at timestamptz not null default now(),
  primary key (symbol, day)
);

create index mn_closes_day on public.mn_closes (day);

-- The latest price of each symbol you hold, during market hours.
create table public.mn_quotes (
  symbol text primary key references public.mn_symbols (symbol) on update cascade on delete cascade,
  price_paise bigint not null check (price_paise between 1 and 100000000),
  -- The close before today's session, for today's change.
  prev_close_paise bigint check (prev_close_paise between 1 and 100000000),
  -- When the market traded at that price.
  market_at timestamptz not null,
  source text not null check (source in ('nse', 'yahoo', 'breeze')),
  fetched_at timestamptz not null default now()
);

-- Each day whose NSE price file was looked for: open when it was there, shut
-- (a holiday) when NSE had none and Yahoo showed no trading either.
create table public.mn_market_days (
  day date primary key,
  open boolean not null,
  fetched_at timestamptz not null default now()
);

-- The price run's bookkeeping, one row: a lease so runs never overlap, how
-- the last run went, and when the symbol lists were last refreshed. The owner
-- reads it for the "as of" line and the stale warning.
create table public.mn_price_state (
  id smallint primary key default 1 check (id = 1),
  lease_until timestamptz,
  last_run_at timestamptz,
  -- What the last run did: which steps, how many prices, and any step's error.
  last_run jsonb,
  -- The last run that fetched prices without an error.
  last_ok_at timestamptz,
  last_error text check (char_length(last_error) <= 2000),
  symbols_at timestamptz
);

insert into public.mn_price_state (id) values (1);

revoke all on table public.mn_symbols, public.mn_trades, public.mn_corporate_actions,
  public.mn_dividends, public.mn_closes, public.mn_quotes, public.mn_market_days,
  public.mn_price_state
  from anon, authenticated;
grant select on table public.mn_symbols, public.mn_trades, public.mn_corporate_actions,
  public.mn_dividends, public.mn_closes, public.mn_quotes, public.mn_market_days,
  public.mn_price_state
  to authenticated;
grant all on table public.mn_symbols, public.mn_trades, public.mn_corporate_actions,
  public.mn_dividends, public.mn_closes, public.mn_quotes, public.mn_market_days,
  public.mn_price_state
  to service_role;

alter table public.mn_symbols enable row level security;
alter table public.mn_trades enable row level security;
alter table public.mn_corporate_actions enable row level security;
alter table public.mn_dividends enable row level security;
alter table public.mn_closes enable row level security;
alter table public.mn_quotes enable row level security;
alter table public.mn_market_days enable row level security;
alter table public.mn_price_state enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.mn_symbols
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_trades
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_corporate_actions
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_dividends
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_closes
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_quotes
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_market_days
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_price_state
  for select to authenticated using ((select private.is_owner()));

-- Every 15 minutes, pg_cron and pg_net POST to /api/sync/prices with the cron
-- secret. The route decides by India time what's due: prices during market
-- hours, the close after it, NSE's file once it's out, and at night the
-- history and the symbol lists. The route's address lives in Vault as
-- invest_prices_url; the secret is the other syncs', cf_sync_secret (both
-- CRON_SECRET). Until both exist the job does nothing.
create function private.invoke_price_sync()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  sync_url text;
  sync_secret text;
begin
  select decrypted_secret into sync_url
  from vault.decrypted_secrets where name = 'invest_prices_url';
  select decrypted_secret into sync_secret
  from vault.decrypted_secrets where name = 'cf_sync_secret';
  if sync_url is null or sync_secret is null then
    return null; -- not switched on yet
  end if;
  -- Wait a little longer than the route's 60 s maxDuration for its reply.
  return net.http_post(
    url := sync_url,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || sync_secret,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 70000
  );
end;
$$;

-- Only the cron job calls it, as postgres, the function's owner.
revoke all on function private.invoke_price_sync() from public, anon, authenticated, service_role;

-- At :07, :22, :37 and :52, clear of the Codeforces sync (:00, :10, …) and
-- the Google sync (:05, :15, …).
select cron.schedule(
  'price-sync',
  '7-59/15 * * * *',
  'select private.invoke_price_sync()'
);
