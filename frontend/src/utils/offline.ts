/// <reference types="vite/client" />
/** Keep the page itself, and the report form, so that they open without a connection (public/sw.js serves them). */
const FILES = 'hydrolens-files'; // names change with the content, so a kept file is never written again
const PAGE = 'hydrolens-page-'; // a new one for every copy: Chrome 159 can refuse to write over an entry, even a deleted one
const PLACES = '/api/v1/regions'; // a report belongs to a place, so the form needs the list

/** True when a whole new copy is there. */
async function keepCopy(): Promise<boolean> {
  const wanted = new Set(performance.getEntriesByType('resource').map((e) => new URL(e.name))
    .filter((u) => u.origin === location.origin && u.pathname.startsWith('/assets/') && !u.pathname.endsWith('.pmtiles')) // the 20 MB satellite picture is read piece by piece
    .map((u) => u.pathname));
  const files = await caches.open(FILES);
  const results = await Promise.allSettled([...wanted].map(async (path) => {
    if (!(await files.match(path))) await files.add(path);
  }));
  // The new page needs its new files. Until all are here, the earlier page and its files stay together.
  if (results.some((r) => r.status === 'rejected')) return false;
  const name = PAGE + Date.now();
  try {
    await (await caches.open(name)).addAll(['/', PLACES]);
  } catch {
    await caches.delete(name);
    return false;
  }
  for (const other of await caches.keys()) if (other.startsWith('hydrolens-') && other !== FILES && other !== name) await caches.delete(other);
  for (const kept of await files.keys()) if (!wanted.has(new URL(kept.url).pathname)) await files.delete(kept);
  return true;
}

export async function prepareOffline(triesLeft = 3) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('/sw.js');
    // everything that is needed to write a report: the sheet itself and the map to mark the spot on
    await Promise.all([import('../components/community/ReportSheet'), import('../stages/MapStage')]);
    await document.fonts.ready;
    // one tab at a time
    const done = await navigator.locks.request('hydrolens-offline', { ifAvailable: true }, (lock) => (lock ? keepCopy() : true));
    if (done) return;
  } catch { /* the site works without it */ }
  if (triesLeft > 1) window.setTimeout(prepareOffline, 60000, triesLeft - 1);
}
