/* Nubento: muestra las notificaciones que manda el servidor (Web Push) y, al tocarlas, abre la web. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let p = {};
  try {
    p = e.data ? e.data.json() : {};
  } catch {
    p = { title: 'Nubento', body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(p.title || 'Nubento', {
      body: p.body || '',
      tag: p.tag || 'nubento',
      renotify: true,
      requireInteraction: Boolean(p.important),
      icon: '/icono-192.png',
      badge: '/favicon-32.png',
      lang: 'es-AR',
      vibrate: p.important ? [200, 100, 200, 100, 300] : [150],
      data: { url: p.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow(url);
    }),
  );
});
