// Service Worker for Kanban PWA
const CACHE_NAME = 'kanban-v1';
const ASSETS = [
    '/',
    '/static/index.html',
    '/static/app.js',
    '/static/styles.css',
    '/static/manifest.json'
];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (e) => {
    if (e.request.method !== 'GET') return;
    if (e.request.url.includes('/api/')) return;

    e.respondWith(
        caches.match(e.request).then((cached) => {
            return cached || fetch(e.request).then((response) => {
                if (response.ok && response.type === 'basic') {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
                }
                return response;
            }).catch(() => caches.match('/static/index.html'));
        })
    );
});

// Handle push notifications
self.addEventListener('push', (e) => {
    const data = e.data ? e.data.json() : { title: 'Kanban', body: 'Nueva notificacion' };
    e.waitUntil(
        self.registration.showNotification(data.title || 'Kanban', {
            body: data.body || '',
            icon: '/static/icon-192.png',
            badge: '/static/icon-192.png'
        })
    );
});
