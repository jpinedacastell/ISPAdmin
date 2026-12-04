// Service worker de ISP Admin.
// Guarda en caché solo archivos estáticos públicos; las páginas con datos
// de clientes siempre van a la red y, si no hay conexión, se muestra /offline.html.
const CACHE = 'ispadmin-v1';
const ESTATICOS = [
    '/offline.html',
    '/css/responsive.css',
    '/manifest.webmanifest',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/favicon.ico'
];

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ESTATICOS)));
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((claves) => Promise.all(claves.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
        event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
        return;
    }
    if (ESTATICOS.includes(new URL(request.url).pathname)) {
        event.respondWith(caches.match(request).then((r) => r || fetch(request)));
    }
});
