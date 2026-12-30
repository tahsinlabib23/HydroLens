import type { HeightGrid } from './geotiff.ts';

/** Cuts off the empty edges: the file is a slightly turned rectangle, so its outer rows and columns are partly blank. */
export function trimEdges(grid: HeightGrid): HeightGrid {
  const { width, height, values } = grid;
  let left = 0;
  let top = 0;
  let right = width - 1;
  let bottom = height - 1;
  const blankInRow = (y: number) => {
    let n = 0;
    for (let x = left; x <= right; x++) if (Number.isNaN(values[y * width + x])) n++;
    return n / (right - left + 1);
  };
  const blankInColumn = (x: number) => {
    let n = 0;
    for (let y = top; y <= bottom; y++) if (Number.isNaN(values[y * width + x])) n++;
    return n / (bottom - top + 1);
  };
  while (right - left > 8 && bottom - top > 8) {
    const sides = [blankInRow(top), blankInRow(bottom), blankInColumn(left), blankInColumn(right)];
    const worst = Math.max(...sides);
    if (worst === 0) break;
    const side = sides.indexOf(worst);
    if (side === 0) top++;
    else if (side === 1) bottom--;
    else if (side === 2) left++;
    else right--;
  }
  const w = right - left + 1;
  const h = bottom - top + 1;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) out.set(values.subarray((top + y) * width + left, (top + y) * width + left + w), y * w);
  return { width: w, height: h, values: out, cell: grid.cell, west: grid.west + left * grid.cell, north: grid.north - top * grid.cell };
}

/**
 * Where the height map is perfectly level. The makers of the Copernicus map flatten rivers and lakes by hand, so a patch
 * without any difference in height is water at the time of the measurement. Returns 1 for such cells.
 */
export function levelWater(grid: HeightGrid): Uint8Array {
  const { width, height, values } = grid;
  const same = (a: number, b: number) => Math.abs(a - b) < 0.004;
  const core = new Uint8Array(width * height);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = values[i];
      if (same(v, values[i - 1]) && same(v, values[i + 1]) && same(v, values[i - width]) && same(v, values[i + width]) && same(v, values[i - width - 1]) && same(v, values[i + width + 1]) && same(v, values[i - width + 1]) && same(v, values[i + width - 1])) core[i] = 1;
    }
  }
  const out = core.slice();
  for (let i = 0; i < core.length; i++) {
    if (!core[i]) continue;
    for (const j of [i - 1, i + 1, i - width, i + width, i - width - 1, i - width + 1, i + width - 1, i + width + 1]) out[j] = 1;
  }
  return joinSteps(grid, out);
}

/** Along a river the level surface goes down in small steps; the narrow slopes between two steps are water as well. */
function joinSteps({ width, height, values }: HeightGrid, water: Uint8Array): Uint8Array {
  const reach = 3;
  const out = water.slice();
  const wetAt = (x: number, y: number, dx: number, dy: number, v: number) => {
    for (let k = 1; k <= reach; k++) {
      const [px, py] = [x + dx * k, y + dy * k];
      if (px < 0 || py < 0 || px >= width || py >= height) return false;
      const i = py * width + px;
      if (water[i]) return Math.abs(values[i] - v) < 0.6;
    }
    return false;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (water[i]) continue;
      if ([[1, 0], [0, 1], [1, 1], [1, -1]].some(([dx, dy]) => wetAt(x, y, dx, dy, values[i]) && wetAt(x, y, -dx, -dy, values[i]))) out[i] = 1;
    }
  }
  return out;
}

export interface Scale {
  /** metres at the bottom and the top of the drawings */
  low: number;
  high: number;
  /** false when the drawings do not begin at sea level */
  fromSea: boolean;
}

/** One vertical scale for the ruler and the cut. It begins at sea level unless the whole place lies far above it. */
export function heightScale(minimum: number, maximum: number): Scale {
  const fromSea = minimum < 16;
  const low = fromSea ? Math.min(0, Math.floor(minimum)) : Math.floor((minimum - 3) / 5) * 5;
  const steps = maximum - low > 60 ? 10 : 5;
  return { low, high: Math.ceil((maximum + 0.5) / steps) * steps, fromSea };
}

export const heightTicks = ({ low, high }: Scale): number[] => {
  const step = high - low > 60 ? 20 : high - low > 24 ? 10 : 5;
  const out: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) out.push(v + 0); // + 0 turns -0 into 0
  return out;
};

// low ground dark and moist, high ground pale and dry
const GROUND: Array<[number, number, number]> = [
  [35, 41, 27],
  [74, 68, 38],
  [128, 104, 62],
  [186, 157, 107],
  [236, 219, 183],
];
const WATER: [number, number, number] = [16, 78, 90];

/** The colour of a height, as [r, g, b]. `from` and `to` are the heights of the darkest and the palest ground. */
export function groundColour(metres: number, from: number, to: number): [number, number, number] {
  const t = Math.max(0, Math.min(0.9999, (metres - from) / Math.max(0.1, to - from))) * (GROUND.length - 1);
  const i = Math.floor(t);
  const f = t - i;
  return [0, 1, 2].map((c) => Math.round(GROUND[i][c] * (1 - f) + GROUND[i + 1][c] * f)) as [number, number, number];
}
export const cssColour = (rgb: number[]) => `rgb(${rgb.join(' ')})`;
export const WATER_COLOUR = cssColour(WATER);

/** The colours cover the heights that nearly all dry cells have, so that one tower does not make the rest look flat. */
export function colourRange({ values }: HeightGrid, water: Uint8Array): [number, number] {
  const dry = values.filter((v, i) => !water[i] && !Number.isNaN(v)).sort();
  if (!dry.length) return [0, 1];
  return [dry[Math.floor(dry.length * 0.02)], dry[Math.floor(dry.length * 0.985)]];
}

/** A map seen from above with light from the north-west. Slopes are strengthened, or the delta would look like a table. */
export function paintGround(grid: HeightGrid, water: Uint8Array, [from, to]: [number, number]): ImageData {
  const { width, height, values, cell } = grid;
  const image = new ImageData(width, height);
  const strength = 55 / Math.max(10, to - from);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const v = values[i];
      if (Number.isNaN(v)) continue;
      const west = values[y * width + Math.max(0, x - 1)];
      const east = values[y * width + Math.min(width - 1, x + 1)];
      const north = values[Math.max(0, y - 1) * width + x];
      const south = values[Math.min(height - 1, y + 1) * width + x];
      const slope = ((east - west + (south - north)) / (2 * cell)) * strength;
      const light = Math.max(0.62, Math.min(1.34, 1 + slope));
      const colour = water[i] ? WATER : groundColour(v, from, to);
      const shade = water[i] ? 1 : light;
      image.data.set([colour[0] * shade, colour[1] * shade, colour[2] * shade, 255], i * 4);
    }
  }
  return image;
}

export interface CutPoint {
  km: number;
  metres: number;
  water: boolean;
}

/** The heights along one row of the map, from west to east. */
export function cutAlong(grid: HeightGrid, water: Uint8Array, row: number): CutPoint[] {
  return Array.from({ length: grid.width }, (_, x) => ({ km: ((x + 0.5) * grid.cell) / 1000, metres: grid.values[row * grid.width + x], water: water[row * grid.width + x] === 1 }));
}
