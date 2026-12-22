/*
 * Nubento: muestra las notificaciones que manda el servidor (Web Push) y, al tocarlas, abre la web.
 * También guarda la página en el celu (no los datos): si el servidor gratis está dormido, la página abre al toque
 * y los datos llegan cuando despierta. Los datos (/api/) siempre van directo al servidor.
 */
const APP = 'nb-app-1';
/** Archivos de la página guardados como mucho (unas cuantas versiones). */
const MAX_ENTRIES = 60;
/** Si la página no llega en este tiempo, se muestra la guardada (y se actualiza igual en segundo plano). */
const NAV_WAIT_MS = 2500;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('nb-app-') && k !== APP) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);

async function prune(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

async function put(req, res) {
  if (!res || !res.ok || res.type !== 'basic') return;
  const cache = await caches.open(APP);
  await cache.put(req, res);
  await prune(cache);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  // Archivos con nombre por versión (no cambian nunca): primero lo guardado.
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            e.waitUntil(put(req, res.clone()));
            return res;
          }),
      ),
    );
    return;
  }
  // La página: primero la red (para tener siempre la última versión); si tarda, la guardada.
  if (req.mode === 'navigate') {
    const key = new Request('/', { credentials: 'same-origin' });
    const net = fetch(req).then((res) => {
      if (res.ok) e.waitUntil(put(key, res.clone()));
      return res;
    });
    e.respondWith(
      (async () => {
        const saved = await caches.match(key);
        if (!saved) return net;
        const timer = new Promise((r) => setTimeout(() => r(null), NAV_WAIT_MS));
        const first = await Promise.race([net.catch(() => null), timer]);
        return first || saved;
      })(),
    );
  }
});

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
      // Las silenciosas (finales, amarillas) reemplazan a la anterior sin sonar ni vibrar.
      renotify: !p.silent,
      silent: Boolean(p.silent),
      requireInteraction: Boolean(p.important),
      icon: '/icono-192.png',
      badge: '/favicon-32.png',
      // Lo que ve el satélite (Android y Chrome; en iPhone no se muestran imágenes).
      ...(p.foto ? { image: p.foto } : {}),
      lang: 'es-AR',
      ...(p.silent ? {} : { vibrate: p.important ? [200, 100, 200, 100, 300] : [150] }),
      actions: p.silent ? [] : [{ action: 'ver', title: 'Ver en el mapa' }, { action: 'callar', title: 'Silenciar 6 h' }],
      data: { url: p.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  if (e.action === 'callar') {
    e.waitUntil(
      self.registration.pushManager.getSubscription().then((s) => s && fetch('/api/push/silencio', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: s.endpoint }) })).catch(() => {}),
    );
    return;
  }
  // «Ver en el mapa» va al mapa; tocar la notificación, a la pantalla de inicio, que dice qué está pasando.
  const mapa = e.action === 'ver';
  const url = ((e.notification.data && e.notification.data.url) || '/') + (mapa ? '#mapa' : '');
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list)
        if ('focus' in c) {
          c.postMessage({ nb: mapa ? 'mapa' : 'inicio' });
          return c.focus();
        }
      return self.clients.openWindow(url);
    }),
  );
});
