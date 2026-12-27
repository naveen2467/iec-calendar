alter table public.leave_applications
  add column if not exists contact_person_name text,
  add column if not exists contact_phone text,
  add column if not exists approver_email text,
  add column if not exists approver_name text;

create index if not exists leave_applications_approver_email_idx
  on public.leave_applications (approver_email);
