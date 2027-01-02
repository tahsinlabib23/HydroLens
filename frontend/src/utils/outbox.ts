import { useSyncExternalStore } from 'react';
import { api, isOffline } from '../api/client';

/** A report waiting on this device for a connection. `key` is its secret: sent twice, it is still stored once. */
export interface WaitingReport {
  key: string;
  regionId: string;
  regionLabel: string;
  payload: Record<string, any>;
  photo: File | null;
  savedAt: string;
  /** why the server refused it; it is not sent again by itself */
  problem?: string;
}

const codeOf = (id: string) => id.slice(0, 8).toUpperCase();

function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('hydrolens', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('outbox', { keyPath: 'key' });
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction('outbox', mode);
      const request = work(tx.objectStore('outbox'));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

let waiting: WaitingReport[] = [];
const listeners = new Set<() => void>();
async function reload() {
  waiting = (await store<WaitingReport[]>('readonly', (s) => s.getAll())).sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  listeners.forEach((f) => f());
}

function subscribe(f: () => void) {
  listeners.add(f);
  if (listeners.size === 1) reload().catch(() => {});
  return () => { listeners.delete(f); };
}
export const useWaitingReports = () => useSyncExternalStore(subscribe, () => waiting);

export async function keepForLater(report: WaitingReport) {
  await store('readwrite', (s) => s.put(report));
  await reload();
}

export async function forget(key: string) {
  await store('readwrite', (s) => s.delete(key));
  await reload();
}

/** Secrets and names are made here; randomUUID needs https, getRandomValues does not. */
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');

// codes of the reports sent from this browser, to look up what became of them
const MINE = 'hydrolens_my_reports';
export function myReportCodes(): string[] {
  try {
    const codes = JSON.parse(window.localStorage.getItem(MINE) || '[]');
    return Array.isArray(codes) ? codes.filter((c) => /^[0-9A-F]{8}$/.test(c)) : [];
  } catch {
    return [];
  }
}
export function rememberReport(id: string): string {
  const code = codeOf(id);
  try {
    window.localStorage.setItem(MINE, JSON.stringify([code, ...myReportCodes().filter((c) => c !== code)].slice(0, 10)));
  } catch { /* private window: the code is still shown once */ }
  return code;
}

let sending = false;
export interface SentReport { code: string; photoRefused: boolean }
async function sendAll(): Promise<SentReport[]> {
  const sent: SentReport[] = [];
  await reload();
  for (const report of waiting) {
    if (report.problem) continue;
    try {
      let photoRefused = false;
      const { id } = await api.createObservation(report.regionId, { ...report.payload, send_key: report.key });
      if (report.photo) {
        try {
          await api.uploadObservationPhoto(id, report.photo);
        } catch (err: any) {
          if (isOffline(err) || err.status === 429) throw err; // the report is stored; the photo follows later
          photoRefused = err.status !== 409; // 409: it arrived the first time
        }
      }
      sent.push({ code: rememberReport(id), photoRefused });
      await forget(report.key);
    } catch (err: any) {
      if (isOffline(err) || err.status === 429) break;
      await keepForLater({ ...report, problem: err.message });
    }
  }
  return sent;
}

/** Send what is waiting. Only one tab at a time does it. Gives the reports that got through. */
export async function sendWaiting(): Promise<SentReport[]> {
  if (sending || !('indexedDB' in window)) return [];
  sending = true;
  try {
    if (!navigator.locks) return await sendAll();
    return await navigator.locks.request('hydrolens-outbox', { ifAvailable: true }, (lock) => (lock ? sendAll() : []));
  } catch {
    return [];
  } finally {
    sending = false;
  }
}
