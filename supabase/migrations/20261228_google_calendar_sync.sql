create table if not exists public.google_calendar_connections (
  user_email text primary key check (user_email = lower(btrim(user_email))),
  google_email text not null,
  refresh_token_ciphertext text not null,
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_sync_error text
);

create table if not exists public.google_calendar_event_map (
  user_email text not null,
  source_type text not null check (source_type in ('daily_plan', 'implementation', 'leave')),
  source_id text not null,
  google_event_id text not null,
  content_hash text not null,
  updated_at timestamptz not null default now(),
  primary key (user_email, source_type, source_id),
  unique (user_email, google_event_id)
);

create table if not exists public.google_calendar_sync_queue (
  user_email text primary key check (user_email = lower(btrim(user_email))),
  requested_at timestamptz not null default now(),
  claimed_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  attempts integer not null default 0,
  last_error text
);

alter table public.google_calendar_connections enable row level security;
alter table public.google_calendar_event_map enable row level security;
alter table public.google_calendar_sync_queue enable row level security;

revoke all on public.google_calendar_connections from public, anon, authenticated;
revoke all on public.google_calendar_event_map from public, anon, authenticated;
revoke all on public.google_calendar_sync_queue from public, anon, authenticated;
grant select, insert, update, delete on public.google_calendar_connections to service_role;
grant select, insert, update, delete on public.google_calendar_event_map to service_role;
grant select, insert, update, delete on public.google_calendar_sync_queue to service_role;

create or replace function public.enqueue_google_calendar_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  affected_email text;
begin
  if tg_op = 'DELETE' then
    affected_email := lower(btrim(old.user_email));
  else
    affected_email := lower(btrim(new.user_email));
  end if;

  if affected_email is not null and affected_email <> '' then
    insert into public.google_calendar_sync_queue (user_email, requested_at, next_attempt_at)
    values (affected_email, clock_timestamp(), clock_timestamp())
    on conflict (user_email) do update
      set requested_at = excluded.requested_at,
          next_attempt_at = excluded.next_attempt_at,
          last_error = null;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.enqueue_google_calendar_sync() from public, anon, authenticated;

drop trigger if exists enqueue_daily_log_google_calendar_sync on public.daily_logs;
create trigger enqueue_daily_log_google_calendar_sync
after insert or update or delete on public.daily_logs
for each row execute function public.enqueue_google_calendar_sync();

drop trigger if exists enqueue_leave_google_calendar_sync on public.leave_applications;
create trigger enqueue_leave_google_calendar_sync
after insert or update or delete on public.leave_applications
for each row execute function public.enqueue_google_calendar_sync();

create or replace function public.claim_google_calendar_sync_jobs(p_limit integer default 10)
returns table (
  user_email text,
  requested_at timestamptz,
  claimed_at timestamptz,
  attempts integer
)
language sql
security definer
set search_path = public
as $$
  with ready_jobs as (
    select queue.user_email
    from public.google_calendar_sync_queue as queue
    where queue.next_attempt_at <= now()
      and (queue.claimed_at is null or queue.claimed_at < now() - interval '10 minutes')
    order by queue.requested_at
    limit greatest(1, least(coalesce(p_limit, 10), 50))
    for update skip locked
  )
  update public.google_calendar_sync_queue as queue
  set claimed_at = clock_timestamp()
  from ready_jobs
  where queue.user_email = ready_jobs.user_email
  returning queue.user_email, queue.requested_at, queue.claimed_at, queue.attempts;
$$;

revoke all on function public.claim_google_calendar_sync_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_google_calendar_sync_jobs(integer) to service_role;
