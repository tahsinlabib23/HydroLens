import type { Bounds } from '../compare/projection.ts';

/** Choosing satellite pictures: dates, the server's rules, and a sensible first proposal. Pure, tested in tests/review.test.mjs. */

export interface CatalogScene {
  id: string;
  collection: string;
  datetime: string;
  platform?: string;
  cloud_cover?: number | null;
  /** west, south, east, north */
  bbox?: number[] | null;
  assets?: string[];
  preview_available?: boolean;
}

export const SENTINEL_2 = 'sentinel-2-l2a';
export const LANDSAT = 'landsat-c2-l2';
export const RADAR = 'sentinel-1-rtc';
export type Collection = typeof SENTINEL_2 | typeof LANDSAT | typeof RADAR;

const DAY = 86_400_000;
/** Bangladesh is six hours ahead of UTC the whole year. */
const DHAKA = 6 * 3_600_000;
/** The server refuses a radar picture that is further from its photo than this. */
export const RADAR_GAP_DAYS = 5;

export const timeOf = (scene: Pick<CatalogScene, 'datetime'>): number => new Date(scene.datetime).getTime();
/** The calendar day in Bangladesh, as a number. */
const dayOf = (scene: CatalogScene): number => Math.floor((timeOf(scene) + DHAKA) / DAY);
/** "2026-12" of a moment in Bangladesh. */
export const monthKey = (time: number): string => new Date(time + DHAKA).toISOString().slice(0, 7);
export const isWetMonth = (key: string): boolean => Number(key.slice(5)) >= 6 && Number(key.slice(5)) <= 10;
export const oldestFirst = (scenes: CatalogScene[]): CatalogScene[] => [...scenes].sort((a, b) => timeOf(a) - timeOf(b));

/** "2026-12-29" moved back by whole months; the 31st becomes the last day of a shorter month. */
export function monthsBefore(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, last))).toISOString().slice(0, 10);
}

/** All months from the first to the last picture, each with its pictures, so that months without any stay visible. */
export function filmMonths(scenes: CatalogScene[]): Array<{ key: string; scenes: CatalogScene[] }> {
  const sorted = oldestFirst(scenes);
  if (!sorted.length) return [];
  const end = monthKey(timeOf(sorted[sorted.length - 1]));
  const months: Array<{ key: string; scenes: CatalogScene[] }> = [];
  let [year, month] = monthKey(timeOf(sorted[0])).split('-').map(Number);
  for (;;) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    months.push({ key, scenes: sorted.filter((s) => monthKey(timeOf(s)) === key) });
    if (key >= end) return months;
    month += 1;
    if (month > 12) [year, month] = [year + 1, 1];
  }
}

/** Degrees of longitude by which the edge of a Sentinel-2 path moves east for each degree of latitude to the north. */
const PATH_SLANT = 0.245;

/**
 * Whether a scene probably shows the whole place. A satellite photographs in slanted strips, so a square at the edge of
 * a strip is cut off aslant; the archive tells only the box around it. A guess for the proposal: the frame itself is measured.
 */
export function framesPlace(scene: CatalogScene, place: Bounds | null, widest = 0): boolean {
  const [west, south, east, north] = scene.bbox || [];
  if (!place || north === undefined) return true;
  if (scene.collection === RADAR) return radarFramesPlace(scene.bbox as Bounds, new Date(scene.datetime).getUTCHours() >= 6, place);
  const cut = scene.collection === SENTINEL_2 && east - west < widest - 0.03 ? PATH_SLANT : 0;
  return place[0] >= west + cut * (place[3] - south) && place[2] <= east - cut * (north - place[1]) && south <= place[1] && north >= place[3];
}

/** How far the path of the radar satellite leans away from north over Bangladesh. */
const RADAR_LEAN = (12 * Math.PI) / 180;

/** The radar strip is a rectangle leaning in the box the archive tells: to the left on the evening pass, to the right in the morning. */
function radarFramesPlace([west, south, east, north]: Bounds, evening: boolean, place: Bounds): boolean {
  const squeeze = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const [cos, sin] = [Math.cos(RADAR_LEAN), Math.sin(RADAR_LEAN)];
  const [wide, high] = [(east - west) * squeeze, north - south];
  const across = (wide * cos - high * sin) / (cos * cos - sin * sin) / 2;
  const along = (high * cos - wide * sin) / (cos * cos - sin * sin) / 2;
  const lean = evening ? sin : -sin;
  return [place[0], place[2]].every((lon) =>
    [place[1], place[3]].every((lat) => {
      const [x, y] = [(lon - (west + east) / 2) * squeeze, lat - (south + north) / 2];
      return Math.abs(x * cos + y * lean) <= across && Math.abs(y * cos - x * lean) <= along;
    }),
  );
}

/** Days between the two dates within the year, 0 to 182: a river in the dry season and in the monsoon differ by themselves. */
export function seasonGap(a: string | undefined, b: string | undefined): number {
  const [x, y] = [a, b].map((v) => new Date(v || '').getTime());
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0;
  const apart = Math.abs(x - y) / DAY;
  const within = apart % 365.25;
  return Math.round(Math.min(within, 365.25 - within));
}

export const daysApart = (a: CatalogScene, b: CatalogScene): number => Math.abs(dayOf(a) - dayOf(b));

const CLEAR = 15;

/**
 * Whether two radar pictures were taken from the same path. Radar looks at the ground aslant: from another path, or on
 * the way north instead of south, the same bank looks different although nothing changed. A satellite passes over a
 * place on one path always at the same time of day, to the minute.
 */
export function samePath(a: CatalogScene, b: CatalogScene): boolean {
  const apart = Math.abs((timeOf(a) % DAY) - (timeOf(b) % DAY));
  return Math.min(apart, DAY - apart) <= 2 * 60_000;
}

/**
 * A first proposal: the newest clear picture, and the clear one closest to a year before it, so that the river stands
 * about as high in both. Falls back to the least cloudy ones.
 */
export function suggestPair(scenes: CatalogScene[], place: Bounds | null): { before: string; after: string } | null {
  const widest = Math.max(0, ...scenes.map((s) => (s.bbox ? s.bbox[2] - s.bbox[0] : 0)));
  const whole = scenes.filter((s) => framesPlace(s, place, widest));
  const pool = oldestFirst(whole.length >= 2 ? whole : scenes);
  if (pool.length < 2) return null;
  const clear = pool.filter((s) => (s.cloud_cover ?? 0) <= CLEAR);
  const from = clear.length >= 2 && dayOf(clear[clear.length - 1]) - dayOf(clear[0]) >= 14 ? clear : pool;
  const after = from[from.length - 1];
  const older = from.filter((s) => dayOf(s) < dayOf(after));
  if (!older.length) return null;
  const comparable = after.collection === RADAR ? older.filter((s) => samePath(s, after)) : older;
  const earlier = comparable.length ? comparable : older;
  const score = (s: CatalogScene) => seasonGap(s.datetime, after.datetime) - Math.min(365, daysApart(s, after)) * 0.5;
  const before = earlier.reduce((best, s) => (score(s) < score(best) ? s : best));
  return { before: before.id, after: after.id };
}

/** The radar pictures to propose for two photos: the nearest ones from one path that show the whole place, else the next best. */
export function suggestRadar(before: CatalogScene[], after: CatalogScene[], place: Bounds | null): { before: CatalogScene | null; after: CatalogScene | null } {
  type Test = (a: CatalogScene, b: CatalogScene) => boolean;
  const fits: Test = (a, b) => timeOf(b) - timeOf(a) >= DAY;
  const alike: Test = (a, b) => fits(a, b) && samePath(a, b);
  const whole: Test = (a, b) => alike(a, b) && framesPlace(a, place) && framesPlace(b, place);
  for (const wanted of [whole, alike, fits])
    for (const first of before) {
      const second = after.find((s) => wanted(first, s));
      if (second) return { before: first, after: second };
    }
  return { before: before[0] ?? null, after: null };
}

export type PairProblem = 'missing' | 'order' | 'same-day' | 'satellite' | 'radar-one' | 'radar-order' | 'radar-close' | 'radar-far';

/** What the server would refuse, found before anything is sent. */
export function pairProblem(before?: CatalogScene, after?: CatalogScene, radarBefore?: CatalogScene, radarAfter?: CatalogScene): PairProblem | null {
  if (!before || !after) return 'missing';
  if (before.collection !== after.collection) return 'satellite';
  if (dayOf(before) === dayOf(after)) return 'same-day';
  if (timeOf(before) >= timeOf(after)) return 'order';
  if (!radarBefore && !radarAfter) return null;
  if (!radarBefore || !radarAfter) return 'radar-one';
  if (timeOf(radarBefore) >= timeOf(radarAfter)) return 'radar-order';
  if (timeOf(radarAfter) - timeOf(radarBefore) < DAY) return 'radar-close';
  if (!nearEnough(before, radarBefore) || !nearEnough(after, radarAfter)) return 'radar-far';
  return null;
}

export const nearEnough = (photo: CatalogScene, radar: CatalogScene): boolean => Math.abs(timeOf(photo) - timeOf(radar)) <= RADAR_GAP_DAYS * DAY;
/** The radar pictures a photo may be paired with, the nearest in time first. */
export const radarFor = (photo: CatalogScene, radars: CatalogScene[]): CatalogScene[] =>
  radars.filter((r) => nearEnough(photo, r)).sort((a, b) => Math.abs(timeOf(a) - timeOf(photo)) - Math.abs(timeOf(b) - timeOf(photo)));
