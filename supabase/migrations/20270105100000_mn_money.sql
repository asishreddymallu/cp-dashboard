-- Money, round 1 (docs/MONEY.md): Spending and the Family loan. What you
-- spend (Need, Want, or Father's, like the mess bill), the categories it's
-- tagged with, money that comes in (credits, and repayments from friends
-- linked to the expense they repay), the monthly allowance, and what you
-- borrow from your parents and pay back. Money tables start with mn_.
-- Nothing is seeded: it starts empty, from 1 Jan 2027.
--
-- Access is every module's: signed out nothing, the owner reads through RLS,
-- and only the server's secret key (service_role) writes, after the owner
-- check. Days are India-time dates. Amounts are rupees held exactly as
-- integer paise (₹12.50 is 1250), from 1 paise to ₹10 lakh.
--
-- The server enforces what a check can't: no future days (a check can't use
-- now()), a Father expense can't be repaid, the repayments on an expense
-- can't pass its amount, and the family loan can't be repaid past what's owed.

-- A category: a place or a type ("Canteen", "Cab", "Mess bill"). Similar
-- names stay separate; only the same name, in any case, is a duplicate.
create table public.mn_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index mn_categories_name on public.mn_categories (lower(name));

-- An expense. Its id is made where it was typed, so a double tap or a retry
-- of Log writes the same row rather than a second one.
create table public.mn_spends (
  id uuid primary key,
  -- The India-time day it was spent.
  day date not null,
  amount_paise bigint not null check (amount_paise between 1 and 100000000),
  -- What it was, as typed: "ice cream hall".
  remarks text not null check (char_length(remarks) between 1 and 120),
  -- Need and Want are your spending; Father's is its own stat, never counted in it.
  kind text not null check (kind in ('need', 'want', 'father')),
  -- A category with expenses can't be deleted: merge it into another instead.
  category_id uuid references public.mn_categories (id) on delete restrict,
  -- Who chose the category: you, or the tagger's guess you kept. The tagger
  -- trusts yours more. None when there's no category.
  category_by text check (category_by in ('you', 'guess')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mn_spends_category_by check ((category_id is null) = (category_by is null))
);

create index mn_spends_day on public.mn_spends (day);
create index mn_spends_category on public.mn_spends (category_id);

-- Money that came in, with its reason ("movie ticket"). A friend's repayment
-- names the expense it repays, and nets against it in that expense's month.
create table public.mn_credits (
  id uuid primary key,
  day date not null,
  amount_paise bigint not null check (amount_paise between 1 and 100000000),
  reason text not null check (char_length(reason) between 1 and 120),
  -- An expense with repayments can't be deleted: unlink them first.
  repays_id uuid references public.mn_spends (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index mn_credits_day on public.mn_credits (day);
create index mn_credits_repays on public.mn_credits (repays_id);

-- The allowance from your parents, counted in the month of its day. Nothing
-- carries forward: each month shows what's left of its own.
create table public.mn_allowances (
  id uuid primary key,
  day date not null,
  amount_paise bigint not null check (amount_paise between 1 and 100000000),
  note text check (char_length(note) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index mn_allowances_day on public.mn_allowances (day);

-- The family loan: money borrowed from your parents beyond the allowance,
-- and what you pay back. Outstanding is all borrowed less all repaid.
-- Borrowing for investing is where round 2 links a loan to its investment.
create table public.mn_family_loan (
  id uuid primary key,
  day date not null,
  kind text not null check (kind in ('borrowed', 'repaid')),
  amount_paise bigint not null check (amount_paise between 1 and 100000000),
  -- What a borrowing was for; a repayment has none.
  purpose text check (purpose in ('investing', 'other')),
  note text check (char_length(note) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mn_family_loan_purpose check ((kind = 'borrowed') = (purpose is not null))
);

create index mn_family_loan_day on public.mn_family_loan (day);

revoke all on table public.mn_categories, public.mn_spends, public.mn_credits,
  public.mn_allowances, public.mn_family_loan
  from anon, authenticated;
grant select on table public.mn_categories, public.mn_spends, public.mn_credits,
  public.mn_allowances, public.mn_family_loan
  to authenticated;
grant all on table public.mn_categories, public.mn_spends, public.mn_credits,
  public.mn_allowances, public.mn_family_loan
  to service_role;

alter table public.mn_categories enable row level security;
alter table public.mn_spends enable row level security;
alter table public.mn_credits enable row level security;
alter table public.mn_allowances enable row level security;
alter table public.mn_family_loan enable row level security;

-- Read-only for the owner. With no write policies, only service_role writes.
create policy "Owner reads" on public.mn_categories
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_spends
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_credits
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_allowances
  for select to authenticated using ((select private.is_owner()));
create policy "Owner reads" on public.mn_family_loan
  for select to authenticated using ((select private.is_owner()));

-- Merges one category into another, in one step: its expenses move to the
-- other, then it's deleted. Answers how many expenses moved. Only the server
-- runs it, after the owner check.
create function public.mn_merge_categories(p_from uuid, p_into uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  moved integer;
begin
  if p_from = p_into then
    raise exception 'A category can''t be merged into itself.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.mn_categories where id = p_into) then
    raise exception 'There''s no category to merge into.' using errcode = 'P0002';
  end if;
  update public.mn_spends set category_id = p_into, updated_at = now()
    where category_id = p_from;
  get diagnostics moved = row_count;
  delete from public.mn_categories where id = p_from;
  if not found then
    raise exception 'There''s no category to merge.' using errcode = 'P0002';
  end if;
  return moved;
end;
$fn$;

revoke all on function public.mn_merge_categories(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mn_merge_categories(uuid, uuid) to service_role;
