import type { LngLat } from '../../../state/useMapDrawing.ts';

/** What a satellite picture shows along the drawn line. */
type RowKind = 'bank' | 'water' | 'many' | 'land' | 'unseen';
export interface BankRow {
  /** "2004" or "2023-11" */
  period: string;
  kind: RowKind;
  /** metres from the start of the line, for `bank` */
  at: number | null;
}

export interface BankHorizon {
  years: number;
  label: string;
  /** the month this is about, 2027-12; null when the last bank is known by its year only */
  due: string | null;
  /** that time is over: the forecast says nothing about what is to come */
  passed: boolean;
  /** the middle estimate; meaningless when the method gives none */
  at: number;
  shift: number;
  wide: [low: number, high: number] | null;
  narrow: [low: number, high: number] | null;
  raw: any;
}

export interface BankForecast {
  length: number;
  lastAt: number;
  lastPeriod: string;
  /** too long ago, or not known when: it says nothing about today's bank */
  old: boolean;
  /** the method gives a distance; otherwise only a range */
  givesDistance: boolean;
  horizons: BankHorizon[];
}

const KIND: Record<string, RowKind> = {
  measured: 'bank',
  water_spans_transect: 'water',
  ambiguous_multiple_edges: 'many',
  water_not_at_start: 'land',
};
/** A bank last seen longer ago than this no longer tells where it is today. */
const OLD_AFTER_YEARS = 2;

const rows = (list: any[] | undefined, name: 'year' | 'period'): BankRow[] =>
  (list ?? []).map((o) => {
    const kind = KIND[o.status] ?? 'unseen';
    return { period: String(o[name]), kind, at: kind === 'bank' && Number.isFinite(Number(o.shoreline_position_m)) ? Number(o.shoreline_position_m) : null };
  });
export const yearRows = (result: any) => rows(result?.measured?.observations, 'year');
export const monthRows = (result: any) => rows(result?.measured?.monthly_observations, 'period');

/** The middle of the period a bank was seen in, as a year with a fraction. */
function yearOf(period: string): number {
  const [year, month] = String(period).split('-').map(Number);
  return month ? year + (month - 0.5) / 12 : year + 0.5;
}

/** The server counts every horizon from the last bank it saw, not from today. */
function dueOf(lastPeriod: string, years: number, now: number): Pick<BankHorizon, 'due' | 'passed'> {
  const at = yearOf(lastPeriod) + years;
  const month = /^\d{4}-\d{2}/.test(lastPeriod) ? Math.round(at * 12 - 0.5) : null;
  return { due: month === null ? null : `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}`, passed: at < now - 0.5 / 12 };
}

const pair = (value: any): [number, number] | null => (Array.isArray(value) && value.length === 2 && value.every((v) => Number.isFinite(Number(v))) ? [Number(value[0]), Number(value[1])] : null);

export function readForecast(result: any, today: Date): BankForecast | null {
  if (!Array.isArray(result?.horizons) || !result.horizons.length) return null;
  const now = today.getFullYear() + (today.getMonth() + 0.5) / 12;
  const lastPeriod = String(result.last_observed_period ?? '');
  const age = now - yearOf(lastPeriod);
  const lastAt = Number(result.last_observed_position_m);
  const givesDistance = result.forecast_method !== 'no_change';
  return {
    length: Number(result.transect_length_m ?? result.measured?.transect_length_m),
    lastAt,
    lastPeriod,
    old: !(age <= OLD_AFTER_YEARS),
    givesDistance,
    horizons: result.horizons.map((h: any) => {
      const shift = Number(h.projected_shift_m ?? h.predicted_shift_m ?? 0);
      return {
        years: Number(h.horizon_years) || 0,
        label: String(h.label ?? h.horizon_label ?? h.horizon ?? ''),
        ...dueOf(lastPeriod, Number(h.horizon_years) || 0, now),
        at: Number(h.predicted_position_m ?? lastAt + shift),
        shift,
        wide: pair(h.band_90_m),
        narrow: pair(h.band_50_m),
        raw: h,
      };
    }),
  };
}

/**
 * The horizons in the shape the map draws. Nothing is put on the map when there is no distance to show (0 m would read
 * as "no erosion") or when the last clear bank is too old to stand for today's.
 */
export function horizonsForMap(forecast: BankForecast | null): any[] {
  if (!forecast || !forecast.givesDistance || forecast.old) return [];
  // a date that is over is no outlook
  return forecast.horizons.filter((h) => !h.passed).map((h) => ({
    ...h.raw,
    horizon_label: h.label,
    horizon_due: h.due,
    predicted_coordinate_wgs84: h.raw.predicted_point_wgs84 ?? h.raw.predicted_coordinate_wgs84,
    predicted_shift_m: h.shift,
    lower_m: h.wide ? h.wide[0] - forecast.lastAt : h.raw.lower_m,
    upper_m: h.wide ? h.wide[1] - forecast.lastAt : h.raw.upper_m,
  }));
}

export function lineLength([a, b]: LngLat[]): number {
  if (!a || !b) return 0;
  const east = (b[0] - a[0]) * 111_320 * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(east, (b[1] - a[1]) * 110_574);
}
