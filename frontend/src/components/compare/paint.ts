import { rampOf, RADAR_STOPS, shadeAt, WATER_STOPS } from './palette.ts';
import type { UtmGrid } from './projection.ts';
import { eachDot, type Warp } from './warp.ts';

/** Value between the four nearest dots; the nearest dot alone where one of them is empty. NaN where there is nothing. */
function valueAt(band: Float32Array, width: number, height: number, nodata: number, column: number, row: number): number {
  const c = Math.max(0, Math.min(width - 1, Math.floor(column)));
  const r = Math.max(0, Math.min(height - 1, Math.floor(row)));
  const c2 = Math.min(width - 1, c + 1);
  const r2 = Math.min(height - 1, r + 1);
  const a = band[r * width + c];
  const b = band[r * width + c2];
  const d = band[r2 * width + c];
  const e = band[r2 * width + c2];
  if (a === nodata || b === nodata || d === nodata || e === nodata || Number.isNaN(a + b + d + e)) {
    const near = band[Math.max(0, Math.min(height - 1, Math.round(row))) * width + Math.max(0, Math.min(width - 1, Math.round(column)))];
    return near === nodata ? NaN : near;
  }
  const u = Math.max(0, column - c);
  const v = Math.max(0, row - r);
  return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v;
}

/** How strongly cloud shows through the hatch under it, 0 to 255. */
const CLOUD_ALPHA = 96;

/**
 * The river picture of one date. Where cloud hid the ground the server has no water share (`share` is empty): there the
 * picture is a pale grey veil, so nobody takes cloud for water or sand.
 */
export function paintWater(index: Float32Array, share: Float32Array | undefined, grid: UtmGrid, nodata: number, warp: Warp): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(warp.width * warp.height * 4);
  const ramp = rampOf(WATER_STOPS);
  const { width, height } = grid;
  eachDot(warp, grid, (at, column, row) => {
    const value = valueAt(index, width, height, nodata, column, row);
    if (Number.isNaN(value)) return;
    const shade = shadeAt(ramp, value);
    const [r, g, b] = [ramp.colours[shade], ramp.colours[shade + 1], ramp.colours[shade + 2]];
    const near = Math.max(0, Math.min(height - 1, Math.round(row))) * width + Math.max(0, Math.min(width - 1, Math.round(column)));
    const p = at * 4;
    if (share && (share[near] === nodata || Number.isNaN(share[near]))) {
      const grey = 70 + (r * 0.3 + g * 0.59 + b * 0.11) * 0.5;
      out[p] = grey * 0.96;
      out[p + 1] = grey;
      out[p + 2] = grey;
      out[p + 3] = CLOUD_ALPHA;
    } else {
      out[p] = r;
      out[p + 1] = g;
      out[p + 2] = b;
      out[p + 3] = 255;
    }
  });
  return out;
}

/** Echo strength from both radar channels, in decibels, brought to 0 to 1. */
const echo = (vv: number, vh: number) => 0.5 * ((vv + 21) / 26) + 0.5 * ((vh + 27) / 23);

export function paintRadar(vv: Float32Array, vh: Float32Array, grid: UtmGrid, nodata: number, warp: Warp): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(warp.width * warp.height * 4);
  const ramp = rampOf(RADAR_STOPS);
  const { width, height } = grid;
  eachDot(warp, grid, (at, column, row) => {
    const a = valueAt(vv, width, height, nodata, column, row);
    const b = valueAt(vh, width, height, nodata, column, row);
    if (Number.isNaN(a + b)) return;
    const shade = shadeAt(ramp, echo(a, b));
    const p = at * 4;
    out[p] = ramp.colours[shade];
    out[p + 1] = ramp.colours[shade + 1];
    out[p + 2] = ramp.colours[shade + 2];
    out[p + 3] = 255;
  });
  return out;
}

/** Less than this share of a half is a sliver at the edge, not a picture. */
const SLIVER = 0.1;

/**
 * Cloud or the edge of the satellite's path can leave one side of a line in the middle empty. Then this tells where the
 * line shows as much of the earlier picture on its west as of the later one on its east: a share of the width. Null when
 * the middle is a good place, or when one of the pictures shows nothing at all.
 */
export function evenLine(before: Uint8ClampedArray, after: Uint8ClampedArray, width: number): number | null {
  const early = new Float64Array(width);
  const late = new Float64Array(width);
  for (let i = 3; i < before.length; i += 4) {
    const x = ((i - 3) / 4) % width;
    if (before[i] === 255) early[x]++;
    if (after[i] === 255) late[x]++;
  }
  const seen = (columns: Float64Array) => columns.reduce((sum, n) => sum + n, 0);
  let east = seen(late);
  if (!east || !early.some(Boolean)) return null;
  const half = Math.floor(width / 2);
  const enough = (before.length / 4 / 2) * SLIVER;
  if (seen(early.slice(0, half)) >= enough && seen(late.slice(half)) >= enough) return null;
  let west = 0;
  for (let x = 0; x < width; x++) {
    west += early[x];
    east -= late[x];
    if (west >= east) return (x + 1) / width;
  }
  return null;
}

/** A ready picture (colours, not measurements) laid onto the map. */
export function warpColours(source: Uint8ClampedArray, grid: UtmGrid, warp: Warp): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(warp.width * warp.height * 4);
  const { width, height } = grid;
  eachDot(warp, grid, (at, column, row) => {
    const c = Math.max(0, Math.min(width - 1, Math.floor(column)));
    const r = Math.max(0, Math.min(height - 1, Math.floor(row)));
    const right = c + 1 < width ? 4 : 0;
    const down = r + 1 < height ? width * 4 : 0;
    const u = Math.max(0, column - c);
    const v = Math.max(0, row - r);
    const s = (r * width + c) * 4;
    const p = at * 4;
    for (let k = 0; k < 4; k++) {
      out[p + k] = (source[s + k] * (1 - u) + source[s + right + k] * u) * (1 - v) + (source[s + down + k] * (1 - u) + source[s + down + right + k] * u) * v;
    }
  });
  return out;
}
