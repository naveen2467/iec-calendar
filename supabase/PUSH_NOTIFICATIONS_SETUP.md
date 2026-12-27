# Push notification setup

The 8:00 AM and 8:00 PM reminders use Web Push, a service worker, Supabase Edge Functions, and Supabase Cron. Cron times are UTC and are set for India Standard Time (UTC+05:30).

## 1. Generate VAPID keys

Run locally:

```powershell
npx --yes web-push generate-vapid-keys
```

Keep the private key secret. The public key is safe to expose in the web app configuration.

## 2. Apply the database migration

Apply `supabase/migrations/20261227_add_push_subscriptions.sql` in the Supabase SQL Editor, or run `npx supabase db push` after linking the project.

## 3. Configure Edge Function secrets and deploy

From the repository root, set the generated keys and a random cron secret:

```powershell
npx supabase secrets set VAPID_PUBLIC_KEY='<public-key>' VAPID_PRIVATE_KEY='<private-key>' VAPID_SUBJECT='mailto:admin@example.com' PUSH_CRON_SECRET='<long-random-secret>'
npx supabase functions deploy register-push
npx supabase functions deploy send-reminders --no-verify-jwt
```

`send-reminders` is deployed without JWT verification so Supabase Cron can call it; it validates the separate `PUSH_CRON_SECRET` header on every request.

## 4. Configure the web app and schedule

Set `VITE_WEB_PUSH_PUBLIC_KEY` to the generated public key in the app's hosting environment, then rebuild/redeploy the app.

In Supabase **Vault**, add secrets named:

- `push_project_url` — the Supabase project URL, for example `https://<project-ref>.supabase.co`
- `push_cron_secret` — the same random value used for `PUSH_CRON_SECRET`

Then run `supabase/setup_push_reminders.sql` in the Supabase SQL Editor. It schedules the reminders for 8:00 AM and 8:00 PM IST.

## 5. Enable on each device

Open the deployed app over HTTPS, sign in, and tap the bell button to allow push notifications. On iPhone/iPad, add the site to the Home Screen first, then enable notifications from the installed app.
