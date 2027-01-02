import { useSyncExternalStore } from 'react';
import { api } from '../api/client';
import { errorText } from './errors.ts';
import { afterFailure } from './sendTurn.ts';

/** A report waiting on this device for a connection. `key` is its secret: sent twice, it is still stored once. */
export interface WaitingReport {
  key: string;
  regionId: string;
  regionLabel: string;
  payload: Record<string, any>;
  photo: File | null;
  savedAt: string;
  /** the server has the words already; only the photo is still here */
  savedId?: string;
  /** why the server refused it; it is not sent again by itself */
  problem?: string;
  /** the server's short code and status for it, so that the words follow the language of the page */
  problemCode?: string;
  problemStatus?: number;
  /** how often the server failed on this one */
  tries?: number;
}

export const problemOf = (report: WaitingReport) => (report.problemCode ? errorText(report.problemCode, report.problemStatus) : report.problem);

const codeOf = (id: string) => id.slice(0, 8).toUpperCase();

function store<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('hydrolens', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('outbox', { keyPath: 'key' });
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      try {
        const tx = db.transaction('outbox', mode);
        const request = work(tx.objectStore('outbox'));
        tx.oncomplete = () => { db.close(); resolve(request.result); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
      } catch (error) { // a browser that cannot store a photo, or a damaged store, throws here
        db.close();
        reject(error);
      }
    };
  });
}

let waiting: WaitingReport[] = [];
const listeners = new Set<() => void>();
async function reload() {
  waiting = (await store<WaitingReport[]>('readonly', (s) => s.getAll())).sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  listeners.forEach((f) => f());
}

// another tab may keep, send or delete a report
const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('hydrolens-outbox') : null;
const readQuietly = () => void reload().catch(() => {});

function subscribe(f: () => void) {
  listeners.add(f);
  if (listeners.size === 1) {
    readQuietly();
    if (tabs) tabs.onmessage = readQuietly;
  }
  return () => {
    listeners.delete(f);
    if (!listeners.size && tabs) tabs.onmessage = null;
  };
}
export const useWaitingReports = () => useSyncExternalStore(subscribe, () => waiting);

export async function keepForLater(report: WaitingReport) {
  await store('readwrite', (s) => s.put(report));
  tabs?.postMessage('changed');
  await reload();
}

export async function forget(key: string) {
  await store('readwrite', (s) => s.delete(key));
  tabs?.postMessage('changed');
  await reload();
}

/** The report as it is now: the person, or another tab, may have deleted it since the list was read. */
const stillHere = (key: string) => store<WaitingReport | undefined>('readonly', (s) => s.get(key));
/** Writes only over a report that is still there, so that a deleted one does not come back. */
async function note(key: string, part: Partial<WaitingReport>) {
  const now = await stillHere(key);
  if (now) await keepForLater({ ...now, ...part });
}

/** A person wants a refused report to be tried once more. */
export const sendAgain = (key: string) => note(key, { problem: undefined, problemCode: undefined, problemStatus: undefined, tries: 0 });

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
  for (const { key } of waiting) {
    const report = await stillHere(key);
    if (!report || report.problem) continue;
    try {
      let photoRefused = false;
      let id = report.savedId;
      if (!id) {
        id = (await api.createObservation(report.regionId, { ...report.payload, send_key: key })).id;
        rememberReport(id);
        // the words are not sent again with every try of the photo: each sending counts against the limit
        if (report.photo) await note(key, { savedId: id });
      }
      if (report.photo && (await stillHere(key))) {
        try {
          await api.uploadObservationPhoto(id, report.photo, key);
        } catch (err: any) {
          if (afterFailure(err) !== 'problem') throw err; // the report is stored; the photo follows later
          photoRefused = err.status !== 409; // 409: it arrived the first time
        }
      }
      sent.push({ code: rememberReport(id), photoRefused });
      await forget(key);
    } catch (err: any) {
      // one report on which the server fails must not hold up the others, and is not given up at the first failure
      const next = afterFailure(err, report.tries);
      if (next === 'stop') break;
      if (next === 'later') await note(key, { tries: (report.tries ?? 0) + 1 });
      else await note(key, { problem: err.message, problemCode: err.code, problemStatus: err.status });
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
