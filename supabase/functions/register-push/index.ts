import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

function isSupportedPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const endpoint = new URL(value);
    return endpoint.protocol === 'https:' && (
      endpoint.hostname === 'fcm.googleapis.com' ||
      endpoint.hostname === 'updates.push.services.mozilla.com' ||
      endpoint.hostname.endsWith('.push.services.mozilla.com') ||
      endpoint.hostname === 'web.push.apple.com' ||
      endpoint.hostname === 'notify.windows.com' ||
      endpoint.hostname.endsWith('.notify.windows.com')
    );
  } catch {
    return false;
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405, headers: corsHeaders });
  }

  try {
    const { action, endpoint, subscription } = await request.json();
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    if (action === 'unsubscribe' && isSupportedPushEndpoint(endpoint)) {
      const { error } = await supabase
        .from('push_subscriptions')
        .delete()
        .eq('endpoint', endpoint);
      if (error) throw error;
      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    if (
      !isSupportedPushEndpoint(subscription?.endpoint) ||
      typeof subscription?.keys?.p256dh !== 'string' ||
      typeof subscription?.keys?.auth !== 'string'
    ) {
      return Response.json({ error: 'Invalid push subscription' }, { status: 400, headers: corsHeaders });
    }

    const { error } = await supabase
      .from('push_subscriptions')
      .upsert({
        endpoint: subscription.endpoint,
        subscription,
        updated_at: new Date().toISOString()
      }, { onConflict: 'endpoint' });

    if (error) throw error;
    return Response.json({ ok: true }, { headers: corsHeaders });
  } catch (error) {
    console.error('Unable to register push subscription:', error);
    return Response.json({ error: 'Unable to save push subscription' }, { status: 500, headers: corsHeaders });
  }
});
