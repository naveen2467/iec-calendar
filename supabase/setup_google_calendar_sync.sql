create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

select cron.unschedule(jobid)
from cron.job
where jobname = 'iec-google-calendar-sync';

select cron.schedule(
  'iec-google-calendar-sync',
  '* * * * *',
  $$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'google_calendar_project_url')
        || '/functions/v1/sync-google-calendar',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'google_calendar_sync_cron_secret')
      ),
      body := '{}'::jsonb
    );
  $$
);
