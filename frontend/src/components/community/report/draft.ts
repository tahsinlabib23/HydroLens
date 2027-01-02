/** The report being written. Kept in this browser until it is sent, so a closed page or a lost connection costs nothing. */
export const DRAFT_KEY = 'hydrolens_report_draft';

export interface Draft {
  reporter: string;
  /** the kind of report; empty until the reporter chooses */
  category: string;
  note: string;
  lat: string;
  lng: string;
  /** metres; only known when the phone gave the position */
  accuracyM: number | null;
  seenDate: string;
  /** the place the report was started for */
  regionId: string | null;
}

export function dayOf(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export const emptyDraft = (today = dayOf()): Draft => ({ reporter: '', category: '', note: '', lat: '', lng: '', accuracyM: null, seenDate: today, regionId: null });

export const hasContent = (d: Draft) => Boolean(d.category || d.note.trim() || d.lat || d.lng || d.reporter.trim());

/** Reads what an earlier visit left. Anything that is not a draft gives an empty one. */
export function readDraft(saved: string | null, today = dayOf()): Draft {
  let old: Partial<Draft> | null = null;
  try {
    old = JSON.parse(saved || 'null');
  } catch {
    /* not ours: start afresh */
  }
  const clean = emptyDraft(today);
  if (!old || typeof old !== 'object') return clean;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    reporter: text(old.reporter),
    category: text(old.category),
    note: text(old.note),
    lat: text(old.lat),
    lng: text(old.lng),
    accuracyM: typeof old.accuracyM === 'number' ? old.accuracyM : null,
    // a day in the future would be refused by the server
    seenDate: /^\d{4}-\d{2}-\d{2}$/.test(text(old.seenDate)) && text(old.seenDate) <= today ? text(old.seenDate) : today,
    regionId: text(old.regionId) || null,
  };
}

const BANGLA_ZERO = 0x09e6;
/** A typed coordinate. Bangla digits and a decimal comma are fine. */
export function toNumber(text: string): number | null {
  const plain = text.trim().replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - BANGLA_ZERO)).replace(',', '.').replace(/°.*$/, '');
  return /^-?\d+(\.\d+)?$/.test(plain) ? Number(plain) : null;
}

/** "24.86, 89.60" copied from another map: both numbers at once. */
export function splitPair(text: string): [lat: string, lng: string] | null {
  for (const between of [/\s*[,;]\s+|\s*;\s*|\s+/, /,/]) {
    const parts = text.trim().split(between);
    // "24,86" is one number with a decimal comma: a bare comma stands between two numbers only when both have a point
    if (between.source === ',' && !parts.every((p) => p.includes('.'))) continue;
    if (parts.length === 2 && parts.every((p) => toNumber(p) !== null)) return [parts[0].trim(), parts[1].trim()];
  }
  return null;
}

/** The box around a place, plus what the server allows beyond it. */
type Bbox = [west: number, south: number, east: number, north: number];
const MARGIN_DEG = 0.05;

export type Spot =
  | { state: 'none' }
  /** one number missing, or not a number */
  | { state: 'unfinished' }
  | { state: 'abroad' }
  | { state: 'far'; at: [lat: number, lng: number]; km: number }
  | { state: 'good'; at: [lat: number, lng: number] };

const KM_PER_DEGREE = 111.2;

/** Whether the written position can go with a report about this place. The server refuses one that lies far from it. */
export function checkSpot(draft: Pick<Draft, 'lat' | 'lng'>, bbox?: Bbox | null): Spot {
  if (!draft.lat.trim() && !draft.lng.trim()) return { state: 'none' };
  const lat = toNumber(draft.lat);
  const lng = toNumber(draft.lng);
  if (lat === null || lng === null) return { state: 'unfinished' };
  if (lat < 20 || lat > 27 || lng < 87.5 || lng > 93) return { state: 'abroad' };
  if (bbox) {
    const [west, south, east, north] = bbox;
    const dx = Math.max(west - lng, lng - east, 0);
    const dy = Math.max(south - lat, lat - north, 0);
    if (Math.max(dx, dy) > MARGIN_DEG) return { state: 'far', at: [lat, lng], km: Math.hypot(dx * Math.cos((lat * Math.PI) / 180), dy) * KM_PER_DEGREE };
  }
  return { state: 'good', at: [lat, lng] };
}

/** The place that does cover a position, if one does; the nearest middle wins where boxes overlap. */
export function placeAround<T extends { center: [number, number]; bbox?: Bbox | null }>(places: readonly T[], [lat, lng]: [number, number]): T | undefined {
  const away = (p: T) => Math.hypot(p.center[0] - lat, p.center[1] - lng);
  return places.filter((p) => p.bbox && checkSpot({ lat: String(lat), lng: String(lng) }, p.bbox).state === 'good').sort((a, b) => away(a) - away(b))[0];
}

/** The step of the sheet an answer of the server belongs to. */
export function stepOfError(message: string): 'place' | 'words' | null {
  if (/geometry|coordinate|envelope|accuracy|geojson|crs/i.test(message)) return 'place';
  if (/time|note|categor|bad_form/i.test(message)) return 'words';
  return null;
}
