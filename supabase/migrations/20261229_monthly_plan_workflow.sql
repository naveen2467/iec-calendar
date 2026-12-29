create table if not exists public.monthly_plan_status (
  user_email text not null,
  user_name text not null,
  state text not null,
  district text,
  year integer not null,
  month integer not null check (month between 1 and 12),
  status text not null default 'draft' check (status in ('draft', 'confirmed')),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  primary key (user_email, year, month)
);

alter table public.monthly_plan_status enable row level security;

grant select, insert, update, delete
  on table public.monthly_plan_status to anon, authenticated;

drop policy if exists "Monthly plan status is readable" on public.monthly_plan_status;
create policy "Monthly plan status is readable"
  on public.monthly_plan_status
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Monthly plan status is insertable" on public.monthly_plan_status;
create policy "Monthly plan status is insertable"
  on public.monthly_plan_status
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Monthly plan status is updateable" on public.monthly_plan_status;
create policy "Monthly plan status is updateable"
  on public.monthly_plan_status
  for update
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Monthly plan status is deleteable" on public.monthly_plan_status;
create policy "Monthly plan status is deleteable"
  on public.monthly_plan_status
  for delete
  to anon, authenticated
  using (true);
