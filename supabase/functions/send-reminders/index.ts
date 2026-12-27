import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-cron-secret'
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const cronSecret = Deno.env.get('PUSH_CRON_SECRET');
  if (!cronSecret || request.headers.get('x-cron-secret') !== cronSecret) {
    return Response.json({ error: 'Unauthorized' }, { status: 401, headers: corsHeaders });
  }

  try {
    const { reminder } = await request.json();
    const morning = reminder === 'plan';
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY');
    const vapidSubject = Deno.env.get('VAPID_SUBJECT');
    if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
      throw new Error('VAPID secrets are not configured.');
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );
    const { data: subscriptions, error } = await supabase
      .from('push_subscriptions')
      .select('endpoint, subscription');
    if (error) throw error;

    const payload = JSON.stringify({
      title: morning ? 'Daily Work Plan Reminder' : 'Daily Implementation Reminder',
      body: morning ? 'Please add today’s work plan.' : 'Please update today’s implementation record.',
      tag: morning ? 'morning-daily-plan' : 'evening-daily-implementation'
    });

    const results = await Promise.allSettled((subscriptions || []).map(async (item) => {
      try {
        await webpush.sendNotification(item.subscription, payload);
      } catch (error) {
        const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error
          ? error.statusCode
          : undefined;
        if (statusCode === 404 || statusCode === 410) {
          const { error: deleteError } = await supabase
            .from('push_subscriptions')
            .delete()
            .eq('endpoint', item.endpoint);
          if (deleteError) throw deleteError;
          return;
        }
        throw error;
      }
    }));

    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length) console.error(`${failed.length} push notifications failed.`);
    return Response.json({
      sent: results.length - failed.length,
      failed: failed.length
    }, { headers: corsHeaders });
  } catch (error) {
    console.error('Daily push dispatch failed:', error);
    return Response.json({ error: 'Daily push dispatch failed' }, { status: 500, headers: corsHeaders });
  }
});
