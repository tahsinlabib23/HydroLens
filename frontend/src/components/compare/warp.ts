import { edgeOf, fromMercator, toMercator, toUtm, type Bounds, type UtmGrid } from './projection.ts';

/** The exact place of a dot is worked out at every 16th dot; between them a straight line is off by far less than a dot. */
const KNOT = 16;

/** How a UTM picture is laid onto the upright picture the map needs. */
export interface Warp {
  width: number;
  height: number;
  /** west, south, east, north in degrees */
  bounds: Bounds;
  /** the true outline of the picture in fractions of the upright one, for clipping what is drawn under it */
  outline: Array<[number, number]>;
  knotsWide: number;
  /** column and row in the UTM picture at each knot */
  columns: Float32Array;
  rows: Float32Array;
}

export function planWarp(grid: UtmGrid): Warp {
  const edge = edgeOf(grid);
  const flat = edge.map(([lon, lat]) => toMercator(lon, lat));
  const west = Math.min(...flat.map((p) => p[0]));
  const east = Math.max(...flat.map((p) => p[0]));
  const south = Math.min(...flat.map((p) => p[1]));
  const north = Math.max(...flat.map((p) => p[1]));
  // Mercator metres are longer than metres on the ground: keep one dot for one dot
  const lat = fromMercator(west, (south + north) / 2)[1];
  const dot = grid.dx / Math.cos((lat * Math.PI) / 180);
  const width = Math.ceil((east - west) / dot);
  const height = Math.ceil((north - south) / dot);
  const knotsWide = Math.floor((width - 1) / KNOT) + 2;
  const knotsHigh = Math.floor((height - 1) / KNOT) + 2;
  const columns = new Float32Array(knotsWide * knotsHigh);
  const rows = new Float32Array(knotsWide * knotsHigh);
  for (let j = 0; j < knotsHigh; j++) {
    for (let i = 0; i < knotsWide; i++) {
      const x = west + ((i * KNOT + 0.5) / width) * (east - west);
      const y = north - ((j * KNOT + 0.5) / height) * (north - south);
      const [e, n] = toUtm(...fromMercator(x, y), grid.zone);
      columns[j * knotsWide + i] = (e - grid.left) / grid.dx - 0.5;
      rows[j * knotsWide + i] = (grid.top - n) / grid.dy - 0.5;
    }
  }
  const [w, s] = fromMercator(west, south);
  const [e, n] = fromMercator(east, north);
  return {
    width,
    height,
    bounds: [w, s, e, n],
    outline: flat.map(([x, y]) => [(x - west) / (east - west), (north - y) / (north - south)]),
    knotsWide,
    columns,
    rows,
  };
}

/** Calls `dot` for every dot of the upright picture that lies on the UTM picture, with its column and row there. */
export function eachDot(warp: Warp, grid: UtmGrid, dot: (at: number, column: number, row: number) => void) {
  const { width, height, knotsWide, columns, rows } = warp;
  const lastColumn = grid.width - 0.5;
  const lastRow = grid.height - 0.5;
  for (let y = 0; y < height; y++) {
    const j = Math.floor(y / KNOT);
    const v = y / KNOT - j;
    for (let i = 0; i * KNOT < width; i++) {
      const a = j * knotsWide + i;
      const b = a + knotsWide;
      const c0 = columns[a] * (1 - v) + columns[b] * v;
      const c1 = columns[a + 1] * (1 - v) + columns[b + 1] * v;
      const r0 = rows[a] * (1 - v) + rows[b] * v;
      const r1 = rows[a + 1] * (1 - v) + rows[b + 1] * v;
      const stop = Math.min(KNOT, width - i * KNOT);
      for (let k = 0; k < stop; k++) {
        const u = k / KNOT;
        const column = c0 + (c1 - c0) * u;
        const row = r0 + (r1 - r0) * u;
        if (column >= -0.5 && row >= -0.5 && column < lastColumn && row < lastRow) dot(y * width + i * KNOT + k, column, row);
      }
    }
  }
}
