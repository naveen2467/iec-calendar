alter table public.leave_applications
  add column if not exists contact_person_name text,
  add column if not exists contact_phone text,
  add column if not exists approver_email text,
  add column if not exists approver_name text,
  add column if not exists approved_by_email text,
  add column if not exists approved_at timestamptz;

create index if not exists leave_applications_approver_email_idx
  on public.leave_applications (approver_email);

alter table public.leave_applications enable row level security;

grant select, insert, update, delete on table public.leave_applications to anon, authenticated;

drop policy if exists "Leave applications are readable" on public.leave_applications;
create policy "Leave applications are readable"
  on public.leave_applications
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Leave applications are insertable" on public.leave_applications;
create policy "Leave applications are insertable"
  on public.leave_applications
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Leave applications are updateable" on public.leave_applications;
create policy "Leave applications are updateable"
  on public.leave_applications
  for update
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "Leave applications are deleteable" on public.leave_applications;
create policy "Leave applications are deleteable"
  on public.leave_applications
  for delete
  to anon, authenticated
  using (true);
