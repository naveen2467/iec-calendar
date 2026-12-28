import { createClient } from 'npm:@supabase/supabase-js@2';

const PAGE_SIZE = 500;
const MAX_EVENTS_PER_USER_PER_RUN = 100;
const GOOGLE_EVENTS_API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

type SyncJob = {
  user_email: string;
  requested_at: string;
  claimed_at: string;
  attempts: number;
};

type SyncEvent = {
  sourceType: 'daily_plan' | 'implementation' | 'leave';
  sourceId: string;
  body: Record<string, unknown>;
};

function requiredSecret(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

function getSupabaseAdmin() {
  return createClient(
    requiredSecret('SUPABASE_URL'),
    requiredSecret('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function decryptRefreshToken(value: string): Promise<string> {
  const [ivValue, encryptedValue] = value.split('.');
  if (!ivValue || !encryptedValue) throw new Error('Stored Google token is invalid.');
  const keyBytes = decodeBase64(requiredSecret('GOOGLE_TOKEN_ENCRYPTION_KEY'));
  if (keyBytes.length !== 32) throw new Error('Google token encryption key must be 32 bytes.');
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decodeBase64(ivValue) },
    key,
    decodeBase64(encryptedValue)
  );
  return new TextDecoder().decode(decrypted);
}

async function getGoogleAccessToken(refreshToken: string): Promise<string> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: requiredSecret('GOOGLE_CLIENT_ID'),
      client_secret: requiredSecret('GOOGLE_CLIENT_SECRET'),
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    })
  });
  const body = await response.json();
  if (!response.ok || typeof body.access_token !== 'string') {
    throw new Error(body.error_description || 'Google access token refresh failed.');
  }
  return body.access_token;
}

async function fetchAllRows(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  table: 'daily_logs' | 'leave_applications' | 'google_calendar_event_map',
  email: string
) {
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('user_email', email)
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

function nextDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

function makeAllDayEvent(
  summary: string,
  startDate: string,
  description: string,
  location?: string
) {
  return {
    summary,
    description: description || undefined,
    location: location || undefined,
    start: { date: startDate },
    end: { date: nextDate(startDate) }
  };
}

function makeSyncEvents(
  email: string,
  logs: Record<string, unknown>[],
  leaves: Record<string, unknown>[]
): SyncEvent[] {
  const events: SyncEvent[] = [];
  for (const log of logs) {
    const date = String(log.log_date || '');
    const slot = String(log.slot || 1);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const location = [
      log.plan_school_name,
      log.plan_gp,
      log.plan_cluster,
      log.plan_block
    ].filter((value) => typeof value === 'string' && value.trim()).join(', ');

    if (log.plan_process_id && log.plan_process_id !== 'LEAVE') {
      const sourceId = `${date}:${slot}:plan`;
      events.push({
        sourceType: 'daily_plan',
        sourceId,
        body: {
          ...makeAllDayEvent(
            `Plan: ${String(log.plan_process_name || log.plan_process_id)}`,
            date,
            [String(log.plan_details || '').trim(), location ? `Location: ${location}` : '']
              .filter(Boolean)
              .join('\n'),
            location
          ),
          extendedProperties: {
            private: { iecCalendarSync: 'v1', iecSource: sourceId, iecOwner: email }
          }
        }
      });
    }

    if (log.actual_process_id) {
      const actualLocation = [
        log.actual_school_name,
        log.actual_gp,
        log.actual_cluster,
        log.actual_block
      ].filter((value) => typeof value === 'string' && value.trim()).join(', ');
      const sourceId = `${date}:${slot}:implementation`;
      events.push({
        sourceType: 'implementation',
        sourceId,
        body: {
          ...makeAllDayEvent(
            `Implementation: ${String(log.actual_process_name || log.actual_process_id)}`,
            date,
            [String(log.actual_details || '').trim(), actualLocation ? `Location: ${actualLocation}` : '']
              .filter(Boolean)
              .join('\n'),
            actualLocation
          ),
          extendedProperties: {
            private: { iecCalendarSync: 'v1', iecSource: sourceId, iecOwner: email }
          }
        }
      });
    }
  }

  for (const leave of leaves) {
    const startDate = String(leave.start_date || '');
    const endDate = String(leave.end_date || '');
    const sourceId = String(leave.id || '');
    if (
      !sourceId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      endDate < startDate
    ) {
      continue;
    }
    const status = String(leave.status || 'Pending');
    events.push({
      sourceType: 'leave',
      sourceId,
      body: {
        summary: `Leave: ${String(leave.leave_type || 'Leave')} (${status})`,
        start: { date: startDate },
        end: { date: nextDate(endDate) },
        description: `Status: ${status}`,
        extendedProperties: {
          private: { iecCalendarSync: 'v1', iecSource: sourceId, iecOwner: email }
        }
      }
    });
  }
  return events;
}

async function hashContent(body: Record<string, unknown>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(body))
  ));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function makeGoogleEventId(email: string, type: string, sourceId: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${email}:${type}:${sourceId}`)
  ));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `iec${hex}`;
}

async function patchGoogleEvent(
  accessToken: string,
  eventId: string,
  body: Record<string, unknown>
): Promise<void> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json'
  };
  const eventUrl = `${GOOGLE_EVENTS_API}/${eventId}`;
  const update = await fetch(eventUrl, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(body)
  });
  if (update.ok) return;
  if (update.status !== 404) {
    const error = await update.json();
    throw new Error(error.error?.message || `Google Calendar update failed (${update.status}).`);
  }

  const create = await fetch(GOOGLE_EVENTS_API, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...body, id: eventId })
  });
  if (create.ok) return;
  if (create.status === 409) {
    const retryUpdate = await fetch(eventUrl, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body)
    });
    if (retryUpdate.ok) return;
  }
  const error = await create.json();
  throw new Error(error.error?.message || `Google Calendar create failed (${create.status}).`);
}

async function syncUserEvents(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  email: string,
  accessToken: string
): Promise<boolean> {
  const [logs, leaves] = await Promise.all([
    fetchAllRows(supabase, 'daily_logs', email),
    fetchAllRows(supabase, 'leave_applications', email)
  ]);
  const events = makeSyncEvents(email, logs, leaves);
  const mappings = await fetchAllRows(supabase, 'google_calendar_event_map', email);

  const hashes = new Map<string, string>();
  mappings.forEach((row) => {
    hashes.set(
      `${String(row.source_type)}:${String(row.source_id)}`,
      String(row.content_hash)
    );
  });
  let updatedEvents = 0;
  for (const event of events) {
    const contentHash = await hashContent(event.body);
    const mappingKey = `${event.sourceType}:${event.sourceId}`;
    if (hashes.get(mappingKey) === contentHash) continue;
    if (updatedEvents >= MAX_EVENTS_PER_USER_PER_RUN) return true;

    const googleEventId = await makeGoogleEventId(email, event.sourceType, event.sourceId);
    await patchGoogleEvent(accessToken, googleEventId, event.body);
    const { error: mappingError } = await supabase
      .from('google_calendar_event_map')
      .upsert({
        user_email: email,
        source_type: event.sourceType,
        source_id: event.sourceId,
        google_event_id: googleEventId,
        content_hash: contentHash,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_email,source_type,source_id' });
    if (mappingError) throw mappingError;
    hashes.set(mappingKey, contentHash);
    updatedEvents += 1;
  }
  return false;
}

async function unclaimJob(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  job: SyncJob,
  nextAttemptAt: string
) {
  const { error } = await supabase
    .from('google_calendar_sync_queue')
    .update({ claimed_at: null, next_attempt_at: nextAttemptAt })
    .eq('user_email', job.user_email)
    .eq('claimed_at', job.claimed_at);
  if (error) throw error;
}

async function processJob(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  job: SyncJob
): Promise<'done' | 'continued' | 'skipped'> {
  const { data: connection, error: connectionError } = await supabase
    .from('google_calendar_connections')
    .select('refresh_token_ciphertext')
    .eq('user_email', job.user_email)
    .maybeSingle();
  if (connectionError) throw connectionError;
  if (!connection) {
    const { data: deletedJobs, error: deleteError } = await supabase
      .from('google_calendar_sync_queue')
      .delete()
      .eq('user_email', job.user_email)
      .eq('requested_at', job.requested_at)
      .select('user_email');
    if (deleteError) throw deleteError;
    if (!deletedJobs?.length) {
      await unclaimJob(supabase, job, new Date().toISOString());
      return 'continued';
    }
    return 'skipped';
  }

  const refreshToken = await decryptRefreshToken(connection.refresh_token_ciphertext);
  const accessToken = await getGoogleAccessToken(refreshToken);
  const hasMore = await syncUserEvents(supabase, job.user_email, accessToken);

  if (hasMore) {
    await unclaimJob(supabase, job, new Date(Date.now() + 60_000).toISOString());
    return 'continued';
  }

  const { error: updateError } = await supabase
    .from('google_calendar_connections')
    .update({ last_synced_at: new Date().toISOString(), last_sync_error: null })
    .eq('user_email', job.user_email);
  if (updateError) throw updateError;

  const { data: deletedJobs, error: deleteError } = await supabase
    .from('google_calendar_sync_queue')
    .delete()
    .eq('user_email', job.user_email)
    .eq('requested_at', job.requested_at)
    .select('user_email');
  if (deleteError) throw deleteError;

  if (!deletedJobs?.length) {
    await unclaimJob(supabase, job, new Date().toISOString());
    return 'continued';
  }
  return 'done';
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok');
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const expectedSecret = Deno.env.get('GOOGLE_CALENDAR_SYNC_CRON_SECRET');
  if (!expectedSecret || request.headers.get('x-cron-secret') !== expectedSecret) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  const { data: jobs, error } = await supabase.rpc('claim_google_calendar_sync_jobs', {
    p_limit: 10
  });
  if (error) {
    console.error('Unable to claim Google Calendar sync jobs:', error.message);
    return Response.json({ error: 'Unable to claim sync jobs.' }, { status: 500 });
  }

  const results = await Promise.allSettled((jobs || []).map(async (job: SyncJob) => {
    try {
      return await processJob(supabase, job);
    } catch (jobError) {
      const message = (jobError instanceof Error ? jobError.message : 'Google Calendar sync failed.')
        .slice(0, 500);
      const { error: statusError } = await supabase
        .from('google_calendar_connections')
        .update({ last_sync_error: message })
        .eq('user_email', job.user_email);
      if (statusError) console.error('Unable to save Google Calendar sync error:', statusError.message);
      const { error: retryError } = await supabase
        .from('google_calendar_sync_queue')
        .update({
          claimed_at: null,
          attempts: job.attempts + 1,
          last_error: message,
          next_attempt_at: new Date(Date.now() + Math.min(60, 2 ** Math.min(job.attempts, 6)) * 60_000).toISOString()
        })
        .eq('user_email', job.user_email)
        .eq('claimed_at', job.claimed_at);
      if (retryError) throw retryError;
      throw jobError;
    }
  }));

  const failed = results.filter((result) => result.status === 'rejected').length;
  if (failed) console.error(`${failed} Google Calendar sync jobs failed.`);
  return Response.json({
    processed: results.length - failed,
    failed
  });
});
