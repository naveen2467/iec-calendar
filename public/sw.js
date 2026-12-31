self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data?.text() || 'Please update your work calendar.' };
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'IEC Work Calendar', {
      body: data.body || 'Please update your work calendar.',
      icon: '/iec-icon-192.png',
      badge: '/iec-icon-192.png',
      tag: data.tag || 'iec-daily-reminder',
      data: { url: '/' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => 'focus' in client);
      return existing ? existing.focus() : self.clients.openWindow('/');
    })
  );
});
