import { useSyncExternalStore } from 'react';
import { api, ApiError, isOffline } from '../../../api/client';
import { keepForLater, newKey, rememberReport } from '../../../utils/outbox';
import { kindText, NO_NAME } from '../reportKinds';
import { observedAtIso } from '../observedAt';
import { saveObservation } from '../saveObservation';
import { dayOf, DRAFT_KEY, emptyDraft, hasContent, readDraft, toNumber, type Draft } from './draft';

export interface SentReport {
  regionId: string;
  category: string;
  at: [lat: number, lng: number] | null;
  accuracyM: number | null;
  photo: 'none' | 'sent' | 'left-out';
  /** to ask later what became of it; missing while the report waits on this device */
  code?: string;
}

interface ReportState {
  draft: Draft;
  /** Held in memory only: a browser cannot store a photo of this size safely. */
  photo: File | null;
  stage: 'writing' | 'sending' | 'sending-photo' | 'photo-failed' | 'sent' | 'waiting';
  /** the report as it was first sent: sent again with the same key, the server stores it once */
  outgoing: { key: string; payload: Record<string, unknown> } | null;
  /** the report the server has, while its photo is still missing */
  saved: { id: string; report: SentReport } | null;
  sent: SentReport | null;
  /** what went wrong, in the server's words, and its short code */
  trouble: { message: string; code: string } | null;
  /** something the reporter asked for that has not arrived yet; sending now would leave it out */
  pending: { gps: boolean; photo: boolean; voice: boolean };
}

/*
 * The report lives outside the window that shows it: the window closes while the reporter marks the place on the map,
 * and may be closed while a report is on its way. Neither may lose the text, the photo or the answer.
 */
const OUTGOING_KEY = 'hydrolens_report_outgoing';
const IDLE = { gps: false, photo: false, voice: false };
/** The stored draft as this tab last read or wrote it: another tab may have begun a report of its own since. */
let mine = stored();
const firstDraft = readDraft(mine);
let state: ReportState = { draft: firstDraft, photo: null, stage: 'writing', outgoing: hasContent(firstDraft) ? storedOutgoing() : null, saved: null, sent: null, trouble: null, pending: IDLE };
const listeners = new Set<() => void>();

function stored(): string | null {
  try {
    return window.localStorage.getItem(DRAFT_KEY);
  } catch {
    return null; // storage is switched off: the draft lives as long as the page
  }
}

/** What was sent before the page was closed or loaded again. Sent once more with its key, it is still one report. */
function storedOutgoing(): ReportState['outgoing'] {
  try {
    const old = JSON.parse(window.localStorage.getItem(OUTGOING_KEY) || 'null');
    return typeof old?.key === 'string' && old.payload ? { key: old.key, payload: old.payload } : null;
  } catch {
    return null;
  }
}

function change(next: Partial<ReportState>) {
  const hadOutgoing = state.outgoing !== null;
  state = { ...state, ...next };
  if (next.draft) {
    try {
      if (hasContent(next.draft)) window.localStorage.setItem(DRAFT_KEY, (mine = JSON.stringify(next.draft)));
      else {
        if (mine !== null && stored() === mine) window.localStorage.removeItem(DRAFT_KEY);
        mine = null;
      }
    } catch {
      /* storage full or switched off: see stored() */
    }
  }
  if ('outgoing' in next || next.draft) {
    try {
      // once the words have arrived the draft is empty, and the key is needed only for the photo in this page
      if (state.outgoing && hasContent(state.draft)) window.localStorage.setItem(OUTGOING_KEY, JSON.stringify(state.outgoing));
      else if (hadOutgoing) window.localStorage.removeItem(OUTGOING_KEY);
    } catch {
      /* as above */
    }
  }
  listeners.forEach((tell) => tell());
}

// another tab sent or deleted the draft that both have open: this one must not send it a second time
globalThis.window?.addEventListener?.('storage', (e) => {
  if (e.key === DRAFT_KEY && e.newValue === null && e.oldValue === mine && state.stage === 'writing') {
    mine = null;
    state = { ...state, draft: emptyDraft(), outgoing: null, trouble: null };
    listeners.forEach((tell) => tell());
  }
});

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};
export const useReport = () => useSyncExternalStore(subscribe, () => state);

/** `placeId`: the open place. A draft belongs to the place where it was begun, until the reporter says otherwise. */
export function editDraft(part: Partial<Draft>, placeId: string | null) {
  if (state.stage !== 'writing') return; // a late answer of the phone must not change what is being sent
  const draft = { ...state.draft, ...part };
  if (!hasContent(draft)) draft.regionId = null;
  else draft.regionId ??= placeId;
  change({ draft, trouble: null, outgoing: null }); // other words are another report
}
export const setPhoto = (photo: File | null) => {
  if (state.stage === 'writing' || state.stage === 'photo-failed') change({ photo });
};
export const setPending = (part: Partial<ReportState['pending']>) => change({ pending: { ...state.pending, ...part } });
export const clearDraft = () => change({ draft: emptyDraft(), photo: null, trouble: null, outgoing: null });
export const startAgain = () => change({ draft: emptyDraft(), photo: null, trouble: null, outgoing: null, saved: null, sent: null, stage: 'writing' });

const asTrouble = (error: unknown) => ({ message: error instanceof Error ? error.message : String(error), code: error instanceof ApiError ? error.code : '' });
const ALREADY_THERE = 409;

/**
 * Without a connection the whole report, photo included, is kept on this device and sent later (utils/outbox.ts).
 * Sends the report, or only its photo when the server already has the rest. `onSaved`: the list of reports has changed.
 */
export async function sendReport(regionId: string, regionLabel: string, onSaved: () => void) {
  if (state.stage === 'sending' || state.stage === 'sending-photo') return;
  const { draft, photo } = state;
  const waiting = state.saved;
  const lat = toNumber(draft.lat);
  const lng = toNumber(draft.lng);
  const at: SentReport['at'] = lat !== null && lng !== null ? [lat, lng] : null;
  const report: SentReport = waiting?.report ?? { regionId, category: draft.category, at, accuracyM: at ? draft.accuracyM : null, photo: photo ? 'sent' : 'none' };
  const outgoing = state.outgoing ?? {
    key: newKey(),
    payload: {
      reporter: draft.reporter.trim() || NO_NAME,
      category: draft.category,
      note: draft.note.trim() || kindText(draft.category)?.plainNote || draft.category,
      geometry: at ? { type: 'Point', coordinates: [at[1], at[0]] } : null,
      // needed to match the report to satellite images of the right date, and to trust its location
      observed_at: observedAtIso(draft.seenDate),
      ...(at && draft.accuracyM != null ? { accuracy_m: draft.accuracyM } : {}),
    },
  };
  let photoTrouble: ReportState['trouble'] = null;
  change({ stage: waiting ? 'sending-photo' : 'sending', trouble: null, outgoing });
  try {
    const missing = await saveObservation(
      waiting?.id ?? null,
      async () => {
        const made = await create(regionId, outgoing, draft.seenDate);
        report.code = rememberReport(made.id);
        // the words have arrived: from here on only the photo can be missing
        change({ saved: { id: made.id, report }, draft: emptyDraft(), ...(photo ? { stage: 'sending-photo' as const } : {}) });
        onSaved();
        return made;
      },
      photo,
      async (id, file) => {
        try {
          await api.uploadObservationPhoto(id, file, outgoing.key);
        } catch (error) {
          if (error instanceof ApiError && error.status === ALREADY_THERE) return; // it had arrived, only the answer was lost
          photoTrouble = asTrouble(error);
          throw error;
        }
      },
      undefined,
      isOffline,
    );
    if (missing) {
      change({ stage: 'photo-failed', trouble: photoTrouble });
      return;
    }
    change({ stage: 'sent', sent: report, saved: null, photo: null, outgoing: null });
    if (photo) onSaved();
  } catch (error) {
    if (isOffline(error)) {
      try {
        await keepForLater({ key: outgoing.key, regionId, regionLabel, payload: outgoing.payload, photo, savedId: state.saved?.id, savedAt: new Date().toISOString() });
        change({ stage: 'waiting', sent: report, draft: emptyDraft(), photo: null, saved: null, outgoing: null });
        return;
      } catch {
        // this browser cannot keep it (a private window, or no space): the words and the photo stay in the form
      }
      if (state.saved) {
        change({ stage: 'photo-failed', trouble: asTrouble(error) });
        return;
      }
    }
    change({ stage: 'writing', trouble: asTrouble(error) });
  }
}

/** A phone whose clock runs ahead writes a time the server calls the future. For a report about today the server's own clock will do. */
async function create(regionId: string, { key, payload }: NonNullable<ReportState['outgoing']>, seenDate: string) {
  try {
    return await api.createObservation(regionId, { ...payload, send_key: key });
  } catch (error) {
    const ahead = error instanceof ApiError && error.status === 422 && /in the future/i.test(error.code);
    if (!ahead || seenDate !== dayOf()) throw error;
    return api.createObservation(regionId, { ...payload, observed_at: undefined, send_key: key });
  }
}

/** The report counts without its photo. */
export function finishWithoutPhoto() {
  if (!state.saved) return;
  change({ stage: 'sent', sent: { ...state.saved.report, photo: 'left-out' }, saved: null, photo: null, trouble: null, outgoing: null });
}
