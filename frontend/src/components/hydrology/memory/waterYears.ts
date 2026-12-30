/** How well the satellites saw the place in a year or month. */
export type Seen = 'well' | 'partly' | 'not';

export interface WaterPeriod {
  /** "2017" or "2022-07" */
  period: string;
  seen: Seen;
  /** share of the watched area with a clear view, in percent */
  coverage: number;
  /** hectares; null when there was no clear view */
  water: number | null;
  always: number | null;
  seasonal: number | null;
  /** water as a share of the ground that was seen, in percent */
  share: number | null;
}

/** Below this part of the best view, a period counts as only partly seen. */
const WELL = 0.9;
/** A period with less than this share of the area in view says almost nothing. */
const HARDLY = 5;

const number = (value: unknown) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));

export function readPeriods(rows: any[] | undefined): WaterPeriod[] {
  const list = rows ?? [];
  const best = Math.max(0, ...list.map((r) => number(r.observed_coverage_percent) ?? 0));
  return list.map((r) => {
    const coverage = number(r.observed_coverage_percent) ?? 0;
    const share = number(r.water_share_of_observed_percent);
    const seen: Seen = share === null || coverage < HARDLY ? 'not' : coverage < WELL * best ? 'partly' : 'well';
    const known = seen !== 'not';
    return {
      period: String(r.period),
      seen,
      coverage,
      water: known ? number(r.water_area_ha) : null,
      always: known ? number(r.permanent_water_area_ha) : null,
      seasonal: known ? number(r.seasonal_water_area_ha) : null,
      share: known ? share : null,
    };
  });
}

/** The most, the least and the latest, only from periods that were well seen. */
export function extremes(periods: WaterPeriod[]): { most: WaterPeriod; least: WaterPeriod; last: WaterPeriod } | null {
  const good = periods.filter((p) => p.seen === 'well' && p.water !== null);
  if (good.length < 3) return null;
  const sorted = [...good].sort((a, b) => a.water! - b.water!);
  return { most: sorted[sorted.length - 1], least: sorted[0], last: good[good.length - 1] };
}

/** Round steps for an axis from 0 to at least `top`. */
export function ticksTo(top: number, wanted = 4): number[] {
  if (!(top > 0)) return [0, 1];
  const rough = top / wanted;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const ticks = [0];
  while (ticks[ticks.length - 1] < top) ticks.push(Number((ticks[ticks.length - 1] + step).toPrecision(6)));
  return ticks;
}
