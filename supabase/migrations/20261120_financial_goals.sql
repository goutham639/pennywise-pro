-- ==============================================================================
-- PennyWise Pro — Optional Migration: Financial Goals Persistence
-- File: supabase/migrations/20261120_financial_goals.sql
--
-- Purpose:
--   Adds the `public.financial_goals` table so clients can create, track,
--   update, and delete savings & Canadian tax goals (RRSP, TFSA, FHSA,
--   Emergency Fund, Tax Reserve, General) with real PostgreSQL persistence
--   and strict Row Level Security (RLS).
--
-- Prerequisites:
--   Run AFTER `pennywise_schema_v3.sql` (depends on `public.profiles` and
--   `public.is_assigned_admin(uuid)`).
--
-- Review before executing in Supabase SQL Editor. Do not run automatically.
-- ==============================================================================

begin;

create table if not exists public.financial_goals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 120),
  category text not null default 'general'
    check (category in ('rrsp', 'tfsa', 'fhsa', 'emergency_fund', 'tax_reserve', 'general')),
  target_amount numeric(12, 2) not null check (target_amount > 0),
  current_amount numeric(12, 2) not null default 0 check (current_amount >= 0),
  target_date date null,
  tax_year integer not null default 2026 check (tax_year between 2020 and 2035),
  notes text null check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_financial_goals_client_year
  on public.financial_goals (client_id, tax_year desc, created_at desc);

-- Guard trigger: prevent ownership transfer and maintain updated_at timestamp
create or replace function public.guard_financial_goals_changes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if new.client_id <> old.client_id then
      raise exception 'Financial goal ownership (client_id) cannot be transferred.';
    end if;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

revoke all on function public.guard_financial_goals_changes() from public, anon;
grant execute on function public.guard_financial_goals_changes() to authenticated, service_role;

drop trigger if exists trg_guard_financial_goals_changes on public.financial_goals;
create trigger trg_guard_financial_goals_changes
  before update on public.financial_goals
  for each row
  execute function public.guard_financial_goals_changes();

-- Enable strict Row Level Security
alter table public.financial_goals enable row level security;

revoke all on table public.financial_goals from public, anon;
grant select, insert, update, delete on table public.financial_goals to authenticated;
grant all on table public.financial_goals to service_role;

-- Clients can read their own goals; assigned tax administrators have read-only visibility
drop policy if exists financial_goals_select_own_or_assigned_admin on public.financial_goals;
create policy financial_goals_select_own_or_assigned_admin
  on public.financial_goals
  for select
  to authenticated
  using (
    client_id = auth.uid()
    or public.is_assigned_admin(client_id)
  );

-- Clients can create goals strictly for themselves
drop policy if exists financial_goals_insert_own on public.financial_goals;
create policy financial_goals_insert_own
  on public.financial_goals
  for insert
  to authenticated
  with check (
    client_id = auth.uid()
  );

-- Clients can update only their own goals
drop policy if exists financial_goals_update_own on public.financial_goals;
create policy financial_goals_update_own
  on public.financial_goals
  for update
  to authenticated
  using (
    client_id = auth.uid()
  )
  with check (
    client_id = auth.uid()
  );

-- Clients can delete only their own goals
drop policy if exists financial_goals_delete_own on public.financial_goals;
create policy financial_goals_delete_own
  on public.financial_goals
  for delete
  to authenticated
  using (
    client_id = auth.uid()
  );

commit;
