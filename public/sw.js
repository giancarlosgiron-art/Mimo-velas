const CACHE_NAME = 'mimo-admin-v5';

// App shell assets to cache on install
const APP_SHELL = [
  '/',
  '/css/style.css',
  '/css/panel.css',
  '/js/menu.js',
  '/js/hoy.js',
  '/js/api.js',
  '/js/dashboard.js',
  '/js/inventory.js',
  '/js/sales.js',
  '/js/customers.js',
  '/js/orders.js',
  '/js/reports.js',
  '/js/expenses.js',
  '/js/main.js',
  '/icon-192.svg',
  '/icon-512.svg',
  '/manifest.json',
];

// Install: pre-cache the app shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_SHELL);
    }).then(() => self.skipWaiting())
  );
});

// Activate: clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// Avisos al celular: pedido nuevo del catálogo
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { title: 'mimo', body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Nuevo pedido', {
    body: d.body || '', tag: d.tag, data: { url: d.url || '/' }, icon: '/icon-192.svg',
  }));
});

// Al tocar el aviso: abre (o enfoca) el panel en Pedidos
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.postMessage({ type: 'open', url }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});

// Fetch: network-only for API calls, network-first for everything else
// (así Gian y Luis ven siempre la última versión; la caché solo se usa sin conexión)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Network-only for API requests — never cache dynamic data
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request));
    return;
  }

  event.respondWith(
    fetch(event.request).then((response) => {
      if (response && response.status === 200 && response.type !== 'opaque' && event.request.method === 'GET') {
        const responseToCache = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache));
      }
      return response;
    }).catch(() =>
      caches.match(event.request).then((cached) =>
        cached || (event.request.mode === 'navigate' ? caches.match('/') : undefined)
      )
    )
  );
});
