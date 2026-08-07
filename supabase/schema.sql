-- Supabase SQL Schema
-- Run this in Supabase SQL Editor first.
-- If you already ran an older schema, run this file again to add the editable consumption columns.

create extension if not exists "pgcrypto";

create table if not exists public.utility_rows (
  id uuid primary key default gen_random_uuid(),
  reading_date date,
  electricity_kw numeric,
  electricity_amount numeric,
  electricity_consumption numeric,
  electricity_note text,
  water_meter numeric,
  water_amount numeric,
  water_consumption numeric,
  water_note text,
  row_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.gas_rows (
  id uuid primary key default gen_random_uuid(),
  gas_date date,
  gas_price numeric,
  gas_consumption numeric,
  gas_note text,
  row_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- Safe upgrades for projects created with the older version.
alter table public.utility_rows add column if not exists electricity_consumption numeric;
alter table public.utility_rows add column if not exists water_consumption numeric;
alter table public.gas_rows add column if not exists gas_consumption numeric;
alter table public.utility_rows add column if not exists electricity_note text;
alter table public.utility_rows add column if not exists water_note text;
alter table public.gas_rows add column if not exists gas_note text;

grant usage on schema public to anon;
grant select, insert, update, delete on table public.utility_rows to anon;
grant select, insert, update, delete on table public.gas_rows to anon;

alter table public.utility_rows enable row level security;
alter table public.gas_rows enable row level security;

-- Simple public policies for a private personal link.
-- Important: anyone who has the deployed website link can read/write unless you add login later.
drop policy if exists "utility_select" on public.utility_rows;
drop policy if exists "utility_insert" on public.utility_rows;
drop policy if exists "utility_update" on public.utility_rows;
drop policy if exists "utility_delete" on public.utility_rows;
drop policy if exists "gas_select" on public.gas_rows;
drop policy if exists "gas_insert" on public.gas_rows;
drop policy if exists "gas_update" on public.gas_rows;
drop policy if exists "gas_delete" on public.gas_rows;

create policy "utility_select" on public.utility_rows for select to anon using (true);
create policy "utility_insert" on public.utility_rows for insert to anon with check (true);
create policy "utility_update" on public.utility_rows for update to anon using (true) with check (true);
create policy "utility_delete" on public.utility_rows for delete to anon using (true);

create policy "gas_select" on public.gas_rows for select to anon using (true);
create policy "gas_insert" on public.gas_rows for insert to anon with check (true);
create policy "gas_update" on public.gas_rows for update to anon using (true) with check (true);
create policy "gas_delete" on public.gas_rows for delete to anon using (true);
