/** The weather forecast as the server passes it on from Open-Meteo: one value per hour, in Bangladesh time. */
export interface HourlyForecast {
  time: string[];
  precipitation: Array<number | null>;
  precipitation_probability: Array<number | null>;
  cloud_cover: Array<number | null>;
}
export interface ForecastDay {
  /** 2026-12-30 */
  date: string;
  /** millimetres in the hours that are still to come; null when the forecast has no number */
  mm: number | null;
  /** the highest chance of rain in any hour still to come, percent */
  chance: number | null;
  cloud: number | null;
}
export interface ForecastStep {
  /** first hour of the step, 2026-12-30T15:00 */
  start: string;
  mm: number | null;
  chance: number | null;
  cloud: number | null;
  past: boolean;
}

export const HOURS_PER_STEP = 3;

const numbers = (values: Array<number | null | undefined>) => values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
const sum = (values: Array<number | null | undefined>) => {
  const known = numbers(values);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};
const highest = (values: Array<number | null | undefined>) => {
  const known = numbers(values);
  return known.length ? Math.max(...known) : null;
};
const mean = (values: Array<number | null | undefined>) => {
  const known = numbers(values);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};

/** The current hour as the forecast writes it: 2026-12-30T15:00, Bangladesh time. */
export function dhakaHour(now: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:00`;
}

export interface Forecast {
  days: ForecastDay[];
  steps: ForecastStep[];
  /** where the present moment lies among the steps, for example 5.7; null when it is outside the forecast */
  now: number | null;
  next24: { mm: number | null; chance: number | null };
  /** the present date in Bangladesh */
  today: string;
}

/** Sorts the hourly numbers into days and into steps of three hours. The hours that have passed do not count for a day. */
export function readForecast(hourly: Partial<HourlyForecast> | null | undefined, now: Date): Forecast | null {
  if (!hourly?.time?.length) return null;
  const hour = dhakaHour(now);
  const today = hour.slice(0, 10);
  // a forecast that was fetched yesterday starts with a day that is over
  const start = Math.max(0, hourly.time.findIndex((t) => t.slice(0, 10) >= today));
  const time = hourly.time.slice(start);
  // Open-Meteo gives the rain of the hour that ENDS at each time; here every hour carries its own rain
  const mm = time.map((_, i) => hourly.precipitation?.[start + i + 1]);
  const chance = time.map((_, i) => hourly.precipitation_probability?.[start + i + 1]);
  const cloud = (hourly.cloud_cover ?? []).slice(start);
  const first = time.findIndex((t) => t >= hour);
  const from = first === -1 ? time.length : first;

  const days: ForecastDay[] = [];
  for (const date of [...new Set(time.map((t) => t.slice(0, 10)))]) {
    const hours = time.map((_, i) => i).filter((i) => time[i].startsWith(date) && i >= from);
    days.push({ date, mm: sum(hours.map((i) => mm[i])), chance: highest(hours.map((i) => chance[i])), cloud: mean(hours.map((i) => cloud[i])) });
  }
  const steps: ForecastStep[] = [];
  for (let i = 0; i < time.length; i += HOURS_PER_STEP) {
    const end = i + HOURS_PER_STEP;
    steps.push({ start: time[i], mm: sum(mm.slice(i, end)), chance: highest(chance.slice(i, end)), cloud: mean(cloud.slice(i, end)), past: end <= from });
  }
  return {
    today,
    days,
    steps,
    now: first === -1 || time[0] > hour ? null : from / HOURS_PER_STEP,
    next24: { mm: sum(mm.slice(from, from + 24)), chance: highest(chance.slice(from, from + 24)) },
  };
}

/** The wettest day still to come, or null when less than a millimetre is expected in all. */
export function wettestDay(days: ForecastDay[]): ForecastDay | null {
  if ((sum(days.map((d) => d.mm)) ?? 0) < 1) return null;
  return days.reduce((best, day) => ((day.mm ?? 0) > (best.mm ?? 0) ? day : best));
}
