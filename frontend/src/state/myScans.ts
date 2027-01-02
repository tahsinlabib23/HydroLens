/** Places this browser scanned. The server shows a scanned place to everybody only after an official has approved it. */
const KEY = 'hydrolens_my_scans';
const MOST = 20;

export function myScans(): string[] {
  try {
    const ids = JSON.parse(window.localStorage.getItem(KEY) || '[]');
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberScan(id: string) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...myScans().filter((x) => x !== id), id].slice(-MOST)));
  } catch {
    // storage is switched off: the scan can be opened until the page is closed
  }
}
