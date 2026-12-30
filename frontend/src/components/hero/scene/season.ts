/**
 * The river year behind the season bar of the opening scene. An illustration of how a big Bangladeshi river behaves:
 * low and clear in winter, brown and full in the monsoon, white with kash flowers when the water falls again.
 * No measured values are used or implied.
 */
export type Rgb = [number, number, number];

export interface RiverLook {
  /** height of the water in the scene, metres above its lowest level */
  level: number;
  /** how fast the water moves, 1 = normal */
  flow: number;
  /** 0 dry straw colour … 1 fresh green */
  green: number;
  /** kash in flower, 0 … 1 */
  bloom: number;
  /** 0 … 1 */
  rain: number;
  /** thickness of the air: share of distance after which things fade */
  haze: number;
  /** clouds covering the sky, and how dark their undersides are */
  cover: number;
  gloom: number;
  sun: number;
  zenith: Rgb;
  horizon: Rgb;
  glow: Rgb;
  silt: Rgb;
}

/** One line per month, January first. Colours are linear light. */
const YEAR: RiverLook[] = [
  { level: 0.3, flow: 0.45, green: 0.42, bloom: 0.1, rain: 0, haze: 0.0042, cover: 0.3, gloom: 0.1, sun: 0.75, zenith: [0.15, 0.225, 0.28], horizon: [0.54, 0.55, 0.53], glow: [0.86, 0.76, 0.6], silt: [0.12, 0.16, 0.145] },
  { level: 0.1, flow: 0.4, green: 0.32, bloom: 0, rain: 0, haze: 0.0038, cover: 0.28, gloom: 0.1, sun: 0.85, zenith: [0.15, 0.235, 0.3], horizon: [0.56, 0.56, 0.52], glow: [0.9, 0.79, 0.6], silt: [0.13, 0.165, 0.14] },
  { level: 0, flow: 0.4, green: 0.28, bloom: 0, rain: 0, haze: 0.004, cover: 0.32, gloom: 0.15, sun: 0.9, zenith: [0.16, 0.235, 0.29], horizon: [0.6, 0.57, 0.49], glow: [0.95, 0.8, 0.57], silt: [0.15, 0.175, 0.14] },
  { level: 0.35, flow: 0.55, green: 0.4, bloom: 0, rain: 0, haze: 0.0037, cover: 0.6, gloom: 0.5, sun: 0.8, zenith: [0.13, 0.195, 0.245], horizon: [0.6, 0.55, 0.45], glow: [0.95, 0.77, 0.52], silt: [0.17, 0.18, 0.135] },
  { level: 1, flow: 0.8, green: 0.62, bloom: 0, rain: 0.1, haze: 0.0033, cover: 0.62, gloom: 0.5, sun: 0.7, zenith: [0.115, 0.18, 0.225], horizon: [0.56, 0.56, 0.5], glow: [0.86, 0.76, 0.58], silt: [0.2, 0.185, 0.13] },
  { level: 2, flow: 1.1, green: 0.85, bloom: 0, rain: 0.55, haze: 0.004, cover: 0.82, gloom: 0.7, sun: 0.4, zenith: [0.095, 0.14, 0.165], horizon: [0.42, 0.46, 0.46], glow: [0.6, 0.61, 0.55], silt: [0.225, 0.185, 0.12] },
  { level: 2.85, flow: 1.4, green: 0.95, bloom: 0, rain: 1, haze: 0.0052, cover: 0.95, gloom: 0.9, sun: 0.25, zenith: [0.08, 0.115, 0.135], horizon: [0.35, 0.4, 0.41], glow: [0.47, 0.51, 0.49], silt: [0.235, 0.185, 0.115] },
  { level: 2.95, flow: 1.35, green: 1, bloom: 0.12, rain: 0.7, haze: 0.0043, cover: 0.86, gloom: 0.75, sun: 0.4, zenith: [0.09, 0.135, 0.165], horizon: [0.44, 0.48, 0.48], glow: [0.62, 0.63, 0.57], silt: [0.225, 0.183, 0.12] },
  { level: 2, flow: 1.1, green: 1, bloom: 0.9, rain: 0, haze: 0.0033, cover: 0.76, gloom: 0.6, sun: 0.8, zenith: [0.075, 0.125, 0.16], horizon: [0.47, 0.535, 0.54], glow: [0.95, 0.83, 0.65], silt: [0.205, 0.182, 0.13] },
  { level: 1.4, flow: 0.85, green: 0.9, bloom: 1, rain: 0, haze: 0.0029, cover: 0.42, gloom: 0.22, sun: 1, zenith: [0.1, 0.19, 0.265], horizon: [0.6, 0.65, 0.64], glow: [1, 0.88, 0.68], silt: [0.175, 0.178, 0.135] },
  { level: 0.95, flow: 0.65, green: 0.72, bloom: 0.55, rain: 0, haze: 0.0033, cover: 0.26, gloom: 0.12, sun: 0.95, zenith: [0.125, 0.215, 0.285], horizon: [0.6, 0.62, 0.58], glow: [0.98, 0.84, 0.63], silt: [0.145, 0.17, 0.14] },
  { level: 0.55, flow: 0.5, green: 0.55, bloom: 0.25, rain: 0, haze: 0.0039, cover: 0.26, gloom: 0.1, sun: 0.8, zenith: [0.145, 0.225, 0.285], horizon: [0.56, 0.57, 0.54], glow: [0.9, 0.78, 0.6], silt: [0.125, 0.165, 0.145] },
];

export const SEPTEMBER = 8;
const MONTHS = YEAR.length;

export type Season = 'winter' | 'hot' | 'monsoon' | 'after';

/** The four parts of the river year, by month (0 = January). */
export function seasonOf(month: number): Season {
  const m = wrapMonth(Math.round(month));
  if (m >= 5 && m <= 8) return 'monsoon';
  if (m === 9 || m === 10) return 'after';
  return m >= 2 && m <= 4 ? 'hot' : 'winter';
}

/** Any number of months, brought back into one year. */
export const wrapMonth = (month: number) => ((month % MONTHS) + MONTHS) % MONTHS;

/** The way round the year from one month to another that is shorter: December to January is one step forward. */
export function shortestStep(from: number, to: number): number {
  const step = wrapMonth(to - from);
  return step > MONTHS / 2 ? step - MONTHS : step;
}

const between = (a: number, b: number, t: number) => a + (b - a) * t;

/** The river between two months, written into `out` so that nothing is created while the scene is running. */
export function lookAt(month: number, out: RiverLook): RiverLook {
  const m = wrapMonth(month);
  const a = YEAR[Math.floor(m)];
  const b = YEAR[(Math.floor(m) + 1) % MONTHS];
  const t = m % 1;
  for (const key of Object.keys(a) as Array<keyof RiverLook>) {
    const from = a[key];
    const to = b[key];
    if (typeof from === 'number') (out[key] as number) = between(from, to as number, t);
    else for (let i = 0; i < 3; i++) (out[key] as Rgb)[i] = between(from[i], (to as Rgb)[i], t);
  }
  return out;
}

export const emptyLook = (): RiverLook => structuredClone(YEAR[SEPTEMBER]);
