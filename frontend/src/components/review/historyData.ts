import type { SpectralHistoryPoint } from '../../types/canalwatch';

/** Two years of monthly readings, ready to draw. Pure, tested in tests/review.test.mjs. */

/** Below this share of the area a monthly mean describes only the part that was free of cloud. */
export const ENOUGH_SEEN = 50;

export interface MonthReading {
  /** "2026-03" */
  period: string;
  date: string | null;
  water: number | null;
  plants: number | null;
  bare: number | null;
  /** share of the area that counted as water, in percent */
  waterShare: number | null;
  /** share of the area that was free of cloud, in percent */
  seen: number | null;
  /** why there is no reading */
  gap: null | 'no-picture' | 'cloud' | 'failed';
  /** a reading from less than half of the area */
  weak: boolean;
}

const number = (value: unknown): number | null => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));

export function readingsOf(points: SpectralHistoryPoint[] | undefined): MonthReading[] {
  return (points || []).map((p) => {
    const [water, plants, bare] = [number(p.mndwi_mean), number(p.ndvi_mean), number(p.ndbi_mean)];
    const seen = number(p.valid_coverage_percent);
    const has = water !== null || plants !== null || bare !== null;
    const failed = p.status === 'catalog_unavailable' || p.status === 'processing_unavailable';
    return {
      period: p.period,
      date: p.acquisition_datetime ?? null,
      water,
      plants,
      bare,
      waterShare: number(p.water_share_percent),
      seen,
      gap: has ? null : failed ? 'failed' : p.status === 'no_scene' ? 'no-picture' : 'cloud',
      weak: has && seen !== null && seen < ENOUGH_SEEN,
    };
  });
}

/** Neighbouring wet months (June to October) as pairs of positions, for the shading behind the charts. */
export function wetSpans(readings: MonthReading[]): Array<[from: number, to: number]> {
  const spans: Array<[number, number]> = [];
  readings.forEach(({ period }, i) => {
    const month = Number(period.slice(5));
    if (month < 6 || month > 10) return;
    const last = spans[spans.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else spans.push([i, i]);
  });
  return spans;
}

export type Measure = 'water' | 'plants' | 'bare';

/** The same scale for every chart, so that their heights can be compared: at least from -0.5 to 0.5. */
export function commonRange(readings: MonthReading[]): [number, number] {
  const all = readings.flatMap((r) => [r.water, r.plants, r.bare]).filter((v): v is number => v !== null);
  const most = Math.max(0.5, ...all.map(Math.abs));
  const edge = Math.min(1, Math.ceil(most * 4) / 4);
  return [-edge, edge];
}

/** What the latest reading is, and how it differs from the same month a year before. */
export function lastAndYearBefore(readings: MonthReading[], measure: Measure): { last: MonthReading; before: MonthReading | null } | null {
  const last = [...readings].reverse().find((r) => r[measure] !== null && !r.weak);
  if (!last) return null;
  const year = `${Number(last.period.slice(0, 4)) - 1}${last.period.slice(4)}`;
  return { last, before: readings.find((r) => r.period === year && r[measure] !== null && !r.weak) ?? null };
}
