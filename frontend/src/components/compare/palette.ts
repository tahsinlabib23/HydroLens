/** Colours of the two kinds of picture that are made from the check's own measurements. The same for both dates. */
type Rgb = [number, number, number];
export type Stops = Array<[value: number, colour: Rgb]>;

/** Water index (MNDWI): plants dark green, bare ground and sand pale, shallow water pale teal, deep or clear water dark. */
export const WATER_STOPS: Stops = [
  [-0.62, [20, 46, 30]],
  [-0.45, [40, 78, 48]],
  [-0.33, [84, 106, 62]],
  [-0.22, [148, 136, 88]],
  [-0.12, [204, 184, 138]],
  [-0.02, [232, 217, 180]],
  [0.06, [188, 208, 192]],
  [0.16, [112, 176, 176]],
  [0.35, [42, 124, 136]],
  [0.6, [15, 78, 94]],
  [0.9, [7, 46, 60]],
];

/** Radar echo, 0 to 1: calm water sends almost nothing back, fields some, buildings and wet banks much. */
export const RADAR_STOPS: Stops = [
  [0, [6, 38, 50]],
  [0.18, [12, 66, 78]],
  [0.32, [48, 88, 76]],
  [0.46, [92, 104, 74]],
  [0.62, [152, 140, 100]],
  [0.8, [212, 194, 152]],
  [1, [250, 240, 216]],
];

const mix = (stops: Stops, value: number): Rgb => {
  const next = stops.findIndex(([v]) => v >= value);
  if (next === 0) return stops[0][1];
  if (next < 0) return stops[stops.length - 1][1];
  const [v0, a] = stops[next - 1];
  const [v1, b] = stops[next];
  const t = (value - v0) / (v1 - v0);
  return a.map((c, i) => c + (b[i] - c) * t) as Rgb;
};

const SHADES = 1024;
export interface Ramp {
  colours: Uint8Array;
  low: number;
  perUnit: number;
}

export function rampOf(stops: Stops): Ramp {
  const low = stops[0][0];
  const high = stops[stops.length - 1][0];
  const colours = new Uint8Array(SHADES * 3);
  for (let i = 0; i < SHADES; i++) colours.set(mix(stops, low + ((high - low) * i) / (SHADES - 1)).map(Math.round), i * 3);
  return { colours, low, perUnit: (SHADES - 1) / (high - low) };
}

/** Where the colour of a value starts in `colours`. */
export const shadeAt = (ramp: Ramp, value: number) => Math.max(0, Math.min(SHADES - 1, Math.round((value - ramp.low) * ramp.perUnit))) * 3;

/** The ramp as a CSS gradient for the legend. */
export function gradientOf(stops: Stops): string {
  const low = stops[0][0];
  const span = stops[stops.length - 1][0] - low;
  return `linear-gradient(90deg, ${stops.map(([v, c]) => `rgb(${c.join(' ')}) ${(((v - low) / span) * 100).toFixed(1)}%`).join(', ')})`;
}
