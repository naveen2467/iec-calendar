import { createClient } from 'npm:@supabase/supabase-js@2';

function requiredSecret(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

function encodeBase64Url(value: Uint8Array): string {
  let binary = '';
  value.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeBase64(value: Uint8Array): string {
  let binary = '';
  value.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function signState(email: string, action: 'connect' | 'disconnect'): Promise<string> {
  const payload = encodeBase64Url(new TextEncoder().encode(JSON.stringify({
    email,
    action,
    expiresAt: Date.now() + 10 * 60 * 1000,
    nonce: crypto.randomUUID()
  })));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(requiredSecret('GOOGLE_OAUTH_STATE_SECRET')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payload)
  ));
  return `${payload}.${encodeBase64Url(signature)}`;
}

async function verifyState(value: string) {
  const [payload, signature, extra] = value.split('.');
  if (!payload || !signature || extra) throw new Error('Invalid OAuth state.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(requiredSecret('GOOGLE_OAUTH_STATE_SECRET')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    decodeBase64Url(signature),
    new TextEncoder().encode(payload)
  );
  if (!valid) throw new Error('Invalid OAuth state signature.');

  const state = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
  if (
    typeof state.email !== 'string' ||
    !['connect', 'disconnect'].includes(state.action) ||
    !Number.isFinite(state.expiresAt) ||
    state.expiresAt < Date.now()
  ) {
    throw new Error('OAuth state expired or invalid.');
  }
  return state as { email: string; action: 'connect' | 'disconnect' };
}

function getSupabaseAdmin() {
  return createClient(
    requiredSecret('SUPABASE_URL'),
    requiredSecret('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

function getAppRedirect(result: 'connected' | 'disconnected' | 'error'): Response {
  const appOrigin = new URL(requiredSecret('APP_ORIGIN'));
  const destination = new URL('/', appOrigin.origin);
  destination.searchParams.set('googleCalendar', result);
  return Response.redirect(destination.toString(), 302);
}

async function signInUrl(email: string, action: 'connect' | 'disconnect'): Promise<string> {
  const clientId = requiredSecret('GOOGLE_CLIENT_ID');
  const redirectUri = requiredSecret('GOOGLE_REDIRECT_URI');
  const scopes = action === 'connect'
    ? ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events']
    : ['openid', 'email'];
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    state: await signState(email, action)
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function exchangeCode(code: string) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: requiredSecret('GOOGLE_CLIENT_ID'),
      client_secret: requiredSecret('GOOGLE_CLIENT_SECRET'),
      redirect_uri: requiredSecret('GOOGLE_REDIRECT_URI'),
      grant_type: 'authorization_code'
    })
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error_description || 'Google authorization failed.');
  return body as { access_token: string; refresh_token?: string };
}

async function getGoogleProfile(accessToken: string) {
  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const profile = await response.json();
  if (!response.ok) throw new Error('Unable to verify the Google account.');
  return profile as { email?: string; email_verified?: boolean };
}

async function encryptRefreshToken(token: string): Promise<string> {
  const keyBytes = decodeBase64(requiredSecret('GOOGLE_TOKEN_ENCRYPTION_KEY'));
  if (keyBytes.length !== 32) throw new Error('Google token encryption key must be 32 bytes.');
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(token)
  ));
  return `${encodeBase64(iv)}.${encodeBase64(encrypted)}`;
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

async function revokeGoogleToken(token: string): Promise<void> {
  const response = await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token })
  });
  if (!response.ok && response.status !== 400) {
    throw new Error('Google access could not be revoked.');
  }
}

async function handleCallback(url: URL): Promise<Response> {
  try {
    const code = url.searchParams.get('code');
    const stateValue = url.searchParams.get('state');
    if (!code || !stateValue) throw new Error('Missing Google authorization details.');

    const state = await verifyState(stateValue);
    const token = await exchangeCode(code);
    const profile = await getGoogleProfile(token.access_token);
    const googleEmail = profile.email?.trim().toLowerCase();
    if (!googleEmail || profile.email_verified !== true || googleEmail !== state.email) {
      throw new Error('Google account email must match the app login email.');
    }

    const supabase = getSupabaseAdmin();
    if (state.action === 'disconnect') {
      const { data: connection, error } = await supabase
        .from('google_calendar_connections')
        .select('refresh_token_ciphertext')
        .eq('user_email', state.email)
        .maybeSingle();
      if (error) throw error;
      if (connection?.refresh_token_ciphertext) {
        await revokeGoogleToken(await decryptRefreshToken(connection.refresh_token_ciphertext));
      }
      if (token.refresh_token) await revokeGoogleToken(token.refresh_token);

      const { error: deleteConnectionError } = await supabase
        .from('google_calendar_connections')
        .delete()
        .eq('user_email', state.email);
      if (deleteConnectionError) throw deleteConnectionError;
      const { error: deleteMapError } = await supabase
        .from('google_calendar_event_map')
        .delete()
        .eq('user_email', state.email);
      if (deleteMapError) throw deleteMapError;
      const { error: deleteQueueError } = await supabase
        .from('google_calendar_sync_queue')
        .delete()
        .eq('user_email', state.email);
      if (deleteQueueError) throw deleteQueueError;
      return getAppRedirect('disconnected');
    }

    if (!token.refresh_token) {
      throw new Error('Google did not issue a refresh token. Revoke prior access and try again.');
    }
    const { error: saveError } = await supabase
      .from('google_calendar_connections')
      .upsert({
        user_email: state.email,
        google_email: googleEmail,
        refresh_token_ciphertext: await encryptRefreshToken(token.refresh_token),
        connected_at: new Date().toISOString(),
        last_synced_at: null,
        last_sync_error: null
      }, { onConflict: 'user_email' });
    if (saveError) throw saveError;

    const requestedAt = new Date().toISOString();
    const { error: queueError } = await supabase
      .from('google_calendar_sync_queue')
      .upsert({
        user_email: state.email,
        requested_at: requestedAt,
        next_attempt_at: requestedAt,
        claimed_at: null,
        attempts: 0,
        last_error: null
      }, { onConflict: 'user_email' });
    if (queueError) throw queueError;

    return getAppRedirect('connected');
  } catch (error) {
    console.error('Google Calendar OAuth failed:', error instanceof Error ? error.message : error);
    return getAppRedirect('error');
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'GET') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const url = new URL(request.url);
  if (url.searchParams.has('code') || url.searchParams.has('error')) {
    return handleCallback(url);
  }

  const action = url.searchParams.get('action');
  if (action !== 'connect' && action !== 'disconnect') {
    return Response.json({ error: 'Unknown Google Calendar action.' }, { status: 400 });
  }
  const email = url.searchParams.get('email')?.trim().toLowerCase() || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ error: 'A valid email is required.' }, { status: 400 });
  }

  try {
    return Response.redirect(await signInUrl(email, action), 302);
  } catch (error) {
    console.error('Unable to start Google Calendar OAuth:', error instanceof Error ? error.message : error);
    return Response.json(
      { error: 'Google Calendar setup is not configured.' },
      { status: 500 }
    );
  }
});
