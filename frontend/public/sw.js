// Lets the page and the report form open without a connection. Online, the newest page always comes from the server.
// Only the page, its files and the public list of places are kept (src/utils/offline.ts); nothing private and no satellite results.
const PLACES = '/api/v1/regions';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** A server that takes longer than this to send the page is as good as away, when a kept copy is there. */
const PATIENCE_MS = 6000;

async function newest(request, key) {
  const kept = await caches.match(key);
  const fresh = fetch(request).then((answer) => {
    if (kept && answer.status >= 502 && answer.status <= 504) throw new Error('no server behind the address');
    return answer;
  });
  if (!kept) return fresh;
  fresh.catch(() => {}); // it may still fail after the kept copy has been given
  const late = new Promise((_, giveUp) => setTimeout(giveUp, PATIENCE_MS));
  try {
    return await Promise.race([fresh, late]);
  } catch {
    return kept;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && url.pathname === '/') event.respondWith(newest(request, '/'));
  else if (url.pathname === PLACES && !url.search) event.respondWith(newest(request, PLACES));
  else if (url.pathname.startsWith('/assets/')) event.respondWith(caches.match(url.pathname + url.search).then((kept) => kept || fetch(request)));
});
