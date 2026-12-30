export interface ChirpsDay {
  date_utc: string;
  center_cell_mm_day: number | null;
  neighborhood_mean_mm_day: number | null;
  neighborhood_min_mm_day: number | null;
  neighborhood_max_mm_day: number | null;
}
export interface RainDay {
  date: string;
  /** null: this server has no measurement of the day, which is not the same as a dry day */
  mm: number | null;
  low: number | null;
  high: number | null;
  /** all rain up to and including this day; null from the first missing day on, because the sum would be too small */
  sofar: number | null;
}

const DAY = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Every calendar day from start to end, with the gaps left visible. */
export function fillDays(days: ChirpsDay[], start: string | null, end: string | null): RainDay[] {
  const known = new Map(days.map((d) => [d.date_utc, d]));
  const from = at(start ?? days[0]?.date_utc ?? '');
  const to = at(end ?? days[days.length - 1]?.date_utc ?? '');
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
  const out: RainDay[] = [];
  let sofar: number | null = 0;
  for (let t = from; t <= to && out.length < 400; t += DAY) {
    const day = known.get(isoDay(t));
    const mm = day?.center_cell_mm_day ?? null;
    sofar = mm === null || sofar === null ? null : sofar + mm;
    out.push({ date: isoDay(t), mm, low: day?.neighborhood_min_mm_day ?? null, high: day?.neighborhood_max_mm_day ?? null, sofar });
  }
  return out;
}

export function wettest(days: RainDay[]): RainDay | null {
  return days.reduce<RainDay | null>((best, day) => (day.mm !== null && day.mm > (best?.mm ?? 0) ? day : best), null);
}

/** The month two months ago: the newest one that CHIRPS has surely published in its final form. */
export function newestFinalMonth(now: Date): { start: string; end: string } {
  return { start: isoDay(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)), end: isoDay(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 0)) };
}

/** The most the server gives or fetches at once. */
export const LONGEST_PERIOD = 366;
export const periodDays = (start: string, end: string) => Math.round((at(end) - at(start)) / DAY) + 1;
export const isPeriod = (start: string, end: string) => Boolean(start && end && start <= end) && periodDays(start, end) <= LONGEST_PERIOD;
