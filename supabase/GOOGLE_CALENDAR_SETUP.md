# Google Calendar automatic sync

The app syncs each connected user's daily plans, implementation entries, and leave dates to that user's primary Google Calendar. The Google account's verified email must match the app login email. Sync is one-way (app to Google), runs from a Supabase Edge Function about once a minute, and does not copy leave reasons, phone numbers, or contact-person details. The app is the source of truth; Google Calendar edits do not sync back. Events already copied to Google are intentionally kept if their app record is deleted or the connection is disconnected.

## Google Cloud setup

1. In Google Cloud Console, create or select a project and enable the **Google Calendar API**.
2. Configure the OAuth consent screen for your users and add these scopes:
   - `openid`
   - `email`
   - `https://www.googleapis.com/auth/calendar.events`
3. Create an OAuth client ID of type **Web application**.
4. Add this exact authorized redirect URI:
   `https://<project-ref>.supabase.co/functions/v1/google-calendar-auth`
5. Keep the OAuth client secret private. Google may require app verification before external users can authorize the Calendar scope.

## Apply and configure Supabase

1. Apply `migrations/20261228_google_calendar_sync.sql` using the Supabase SQL Editor or `supabase db push`.
2. Set Edge Function secrets. Generate the two random values locally; the token-encryption key must decode from Base64 to exactly 32 bytes:

   ```powershell
   node -e "const c=require('crypto'); console.log(c.randomBytes(32).toString('base64'))"
   ```

   Use one generated value for `GOOGLE_OAUTH_STATE_SECRET`, and another for `GOOGLE_TOKEN_ENCRYPTION_KEY`. Generate a third value for `GOOGLE_CALENDAR_SYNC_CRON_SECRET`; use that same value in both Edge Function secrets and the SQL Vault secret below.

   ```sh
   supabase secrets set \
     GOOGLE_CLIENT_ID="..." \
     GOOGLE_CLIENT_SECRET="..." \
     GOOGLE_REDIRECT_URI="https://<project-ref>.supabase.co/functions/v1/google-calendar-auth" \
     GOOGLE_OAUTH_STATE_SECRET="..." \
     GOOGLE_TOKEN_ENCRYPTION_KEY="..." \
     GOOGLE_CALENDAR_SYNC_CRON_SECRET="..." \
     APP_ORIGIN="https://<your-app-domain>"
   ```

   `APP_ORIGIN` must be the app's origin only (scheme and host, no path or trailing slash).
3. Deploy both functions with JWT verification disabled. The OAuth callback uses signed state and Google-verified email; the background function separately requires the cron secret.

   ```sh
   supabase functions deploy google-calendar-auth --no-verify-jwt
   supabase functions deploy sync-google-calendar --no-verify-jwt
   ```
4. In the Supabase SQL Editor, store the project URL and the same cron secret in Vault, then run `setup_google_calendar_sync.sql`:

   ```sql
   select vault.create_secret(
     'https://<project-ref>.supabase.co',
     'google_calendar_project_url'
   );

   select vault.create_secret(
     '<same value as GOOGLE_CALENDAR_SYNC_CRON_SECRET>',
     'google_calendar_sync_cron_secret'
   );
   ```
5. Sign in to the app, open **Home**, and choose **Connect Google Calendar**. Authorize the Google account whose email matches the app login. The first sync may take several one-minute runs if the account has many entries.

The app stores only an AES-GCM-encrypted Google refresh token in a table inaccessible to browser roles. Disconnecting revokes the token and stops future syncs; already-created Google Calendar events remain.

For ongoing background sync, publish the Google OAuth consent configuration for your intended audience. Google OAuth projects left in Testing mode may issue refresh tokens that expire after seven days.
