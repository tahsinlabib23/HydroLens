// Lets the page and the report form open without a connection. Online, the newest page always comes from the server.
// Only the page, its files and the public list of places are kept (src/utils/offline.ts); nothing private and no satellite results.
const PLACES = '/api/v1/regions';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

async function newest(request, key) {
  try {
    return await fetch(request);
  } catch (err) {
    const kept = await caches.match(key);
    if (kept) return kept;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && url.pathname === '/') event.respondWith(newest(request, '/'));
  else if (url.pathname === PLACES && !url.search) event.respondWith(newest(request, PLACES));
  else if (url.pathname.startsWith('/assets/')) event.respondWith(caches.match(url.pathname).then((kept) => kept || fetch(request)));
});
