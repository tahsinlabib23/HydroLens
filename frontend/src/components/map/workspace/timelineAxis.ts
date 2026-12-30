/** Dates of the saved checks on a real time axis. Pure functions, tested in tests/mapWorkspace.test.mjs. */

const DAY = 86_400_000;
/** Bangladesh is six hours ahead of UTC the whole year. */
const DHAKA = 6 * 3_600_000;

export interface Axis {
  start: number;
  end: number;
}
export interface Span {
  from: number;
  to: number;
}

const time = (value?: string | null): number | null => {
  const t = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
};
const monthStart = (year: number, month: number) => Date.UTC(year, month, 1) - DHAKA;
const inDhaka = (t: number) => {
  const d = new Date(t + DHAKA);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
};

/** Whole months around all pictures, at least half a year long. Null without any date. */
export function axisOf(dates: Array<string | null | undefined>): Axis | null {
  const times = dates.map(time).filter((t): t is number => t !== null);
  if (!times.length) return null;
  const first = inDhaka(Math.min(...times));
  const last = inDhaka(Math.max(...times));
  const months = (last.year - first.year) * 12 + last.month - first.month + 1;
  return { start: monthStart(first.year, first.month - Math.max(0, 6 - months)), end: monthStart(last.year, last.month + 1) };
}

/** Where a moment lies on the axis, from 0 to 100. */
export const placeOn = (axis: Axis, value?: string | number | null): number | null => {
  const t = typeof value === 'number' ? value : time(value);
  if (t === null) return null;
  return Math.max(0, Math.min(100, ((t - axis.start) / (axis.end - axis.start)) * 100));
};

/** The wet months, June to October, cut to the axis. */
export function monsoons(axis: Axis): Span[] {
  const spans: Span[] = [];
  for (let year = inDhaka(axis.start).year; year <= inDhaka(axis.end).year; year += 1) {
    const from = Math.max(axis.start, monthStart(year, 5));
    const to = Math.min(axis.end, monthStart(year, 10));
    if (to - from > DAY) spans.push({ from, to });
  }
  return spans;
}

export interface Tick {
  at: number;
  /** the year is written with the first month and where a new year begins */
  withYear: boolean;
}

/** Months to write under an axis `width` pixels long: evenly spaced, each with room for "Dec 2025". */
export function monthTicks(axis: Axis, width: number): Tick[] {
  const LABEL = 68;
  const first = inDhaka(axis.start);
  const months = Math.round((axis.end - axis.start) / DAY / 30.44);
  const step = [1, 2, 3, 6, 12, 24, 60].find((n) => (width / months) * n >= LABEL) ?? 120;
  const ticks: Tick[] = [];
  let year = 0;
  for (let m = 0; m < months; m += step) {
    const at = monthStart(first.year, first.month + m);
    if ((width * (axis.end - at)) / (axis.end - axis.start) < LABEL / 2) break; // it would stick out at the end
    ticks.push({ at, withYear: inDhaka(at).year !== year });
    year = inDhaka(at).year;
  }
  return ticks;
}

/** Number of the check whose dot is nearest to a point (0 to 100) on the axis. */
export function nearestTo(places: Array<number | null>, at: number): number {
  let best = 0;
  let gap = Infinity;
  places.forEach((place, i) => {
    if (place !== null && Math.abs(place - at) < gap) {
      gap = Math.abs(place - at);
      best = i;
    }
  });
  return best;
}

/** "May", or "Jan 2027" where a new year begins and at the start of the axis. */
export function monthName(t: number, lang: 'en' | 'bn', withYear: boolean): string {
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', { timeZone: 'Asia/Dhaka', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }).format(t);
}
