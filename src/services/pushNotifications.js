import { supabase } from '../lib/supabase';

function getApplicationServerKey() {
  const key = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY;
  if (!key) {
    throw new Error('Push notifications are not configured. Set VITE_WEB_PUSH_PUBLIC_KEY and redeploy the app.');
  }
  const padding = '='.repeat((4 - (key.length % 4)) % 4);
  const base64 = (key + padding).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

export async function enablePushNotifications() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Push notifications are not supported by this browser.');
  }
  if (!('Notification' in window)) {
    throw new Error('This browser does not support notifications.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Allow notifications in your browser settings to receive reminders.');
  }

  const registration = await navigator.serviceWorker.register('/sw.js');
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing || await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: getApplicationServerKey()
  });
  const { error } = await supabase.functions.invoke('register-push', {
    body: {
      subscription: subscription.toJSON()
    }
  });

  if (error) throw error;
}

export async function disablePushNotifications() {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  const { error } = await supabase.functions.invoke('register-push', {
    body: {
      action: 'unsubscribe',
      endpoint: subscription.endpoint
    }
  });
  if (error) throw error;
  await subscription.unsubscribe();
}
