/**
 * Where things lie on the ground. The server's rasters and the satellite tiles use UTM metres, the map uses web
 * Mercator metres. WGS 84 throughout; the series below are exact to well under a millimetre inside a zone.
 */
const RADIUS = 6_378_137;
const FLATTENING = 1 / 298.257223563;
const SCALE = 0.9996;
const FALSE_EAST = 500_000;
const RAD = Math.PI / 180;

const n = FLATTENING / (2 - FLATTENING);
/** Radius of the circle with the length of a meridian. */
const A = (RADIUS / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
const E = (2 * Math.sqrt(n)) / (1 + n);
const FORWARD = [
  n / 2 - (2 / 3) * n ** 2 + (5 / 16) * n ** 3 + (41 / 180) * n ** 4,
  (13 / 48) * n ** 2 - (3 / 5) * n ** 3 + (557 / 1440) * n ** 4,
  (61 / 240) * n ** 3 - (103 / 140) * n ** 4,
  (49561 / 161280) * n ** 4,
];
const BACK = [
  n / 2 - (2 / 3) * n ** 2 + (37 / 96) * n ** 3 - (1 / 360) * n ** 4,
  (1 / 48) * n ** 2 + (1 / 15) * n ** 3 - (437 / 1440) * n ** 4,
  (17 / 480) * n ** 3 - (37 / 840) * n ** 4,
  (4397 / 161280) * n ** 4,
];
const TO_LATITUDE = [
  2 * n - (2 / 3) * n ** 2 - 2 * n ** 3 + (116 / 45) * n ** 4,
  (7 / 3) * n ** 2 - (8 / 5) * n ** 3 - (227 / 45) * n ** 4,
  (56 / 15) * n ** 3 - (136 / 35) * n ** 4,
  (4279 / 630) * n ** 4,
];

export type Point = [x: number, y: number];
/** west, south, east, north */
export type Bounds = [number, number, number, number];

const middleOf = (zone: number) => (zone * 6 - 183) * RAD;
export const utmZoneOf = (lon: number) => Math.floor((lon + 180) / 6) + 1;

/** Longitude and latitude to metres in a UTM zone of the northern half of the earth. */
export function toUtm(lon: number, lat: number, zone: number): Point {
  const s = Math.sin(lat * RAD);
  const t = Math.sinh(Math.atanh(s) - E * Math.atanh(E * s));
  const away = lon * RAD - middleOf(zone);
  const xi = Math.atan2(t, Math.cos(away));
  const eta = Math.asinh(Math.sin(away) / Math.hypot(t, Math.cos(away)));
  let x = eta;
  let y = xi;
  FORWARD.forEach((a, i) => {
    const j = 2 * (i + 1);
    x += a * Math.cos(j * xi) * Math.sinh(j * eta);
    y += a * Math.sin(j * xi) * Math.cosh(j * eta);
  });
  return [FALSE_EAST + SCALE * A * x, SCALE * A * y];
}

export function fromUtm(east: number, north: number, zone: number): Point {
  const xi = north / (SCALE * A);
  const eta = (east - FALSE_EAST) / (SCALE * A);
  let y = xi;
  let x = eta;
  BACK.forEach((b, i) => {
    const j = 2 * (i + 1);
    y -= b * Math.sin(j * xi) * Math.cosh(j * eta);
    x -= b * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const conformal = Math.asin(Math.sin(y) / Math.cosh(x));
  let lat = conformal;
  TO_LATITUDE.forEach((d, i) => {
    lat += d * Math.sin(2 * (i + 1) * conformal);
  });
  return [(middleOf(zone) + Math.atan2(Math.sinh(x), Math.cos(y))) / RAD, lat / RAD];
}

export const toMercator = (lon: number, lat: number): Point => [RADIUS * lon * RAD, RADIUS * Math.asinh(Math.tan(lat * RAD))];
export const fromMercator = (x: number, y: number): Point => [x / RADIUS / RAD, Math.atan(Math.sinh(y / RADIUS)) / RAD];

/** A picture whose dots are square to a UTM zone. `left` and `top` are the outer corner of its first dot. */
export interface UtmGrid {
  zone: number;
  left: number;
  top: number;
  /** size of one dot in metres */
  dx: number;
  dy: number;
  width: number;
  height: number;
}

/** Sentinel-2 pictures are cut into squares of 109.8 km that start 20 m outside the letters of the military grid. */
const TILE_METRES = 109_800;
const BAND_ROWS = 2_000_000;

/**
 * The square that a Sentinel-2 scene covers, read from the tile name in its id ("…_T45RYH_…").
 * Null for other satellites: their names do not say where the picture's corner is.
 */
export function sentinel2Tile(sceneId: string): { zone: number; left: number; top: number; metres: number } | null {
  const found = /_T(\d{2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])_/.exec(sceneId);
  if (!found) return null;
  const zone = Number(found[1]);
  const [, , band, column, row] = found;
  if (band < 'N') return null; // south of the equator
  const columns = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'][(zone - 1) % 3];
  const at = columns.indexOf(column);
  if (at < 0) return null;
  const rows = 'ABCDEFGHJKLMNPQRSTUV';
  let north = ((rows.indexOf(row) + (zone % 2 ? 0 : 15)) % 20) * 100_000;
  // the row letters repeat every 2000 km: take the one inside the latitude band
  const lowest = toUtm(middleOf(zone) / RAD, 'NPQRSTUVWX'.indexOf(band) * 8, zone)[1];
  while (north + 100_000 <= lowest) north += BAND_ROWS;
  return { zone, left: (at + 1) * 100_000 - 40, top: north + 100_020, metres: TILE_METRES };
}

/** Outline of a UTM picture in longitude and latitude, as points along its edge from the upper left corner on. */
export function edgeOf(grid: UtmGrid, perSide = 8): Point[] {
  const { left, top, zone } = grid;
  const right = left + grid.width * grid.dx;
  const bottom = top - grid.height * grid.dy;
  const corners: Point[] = [[left, top], [right, top], [right, bottom], [left, bottom]];
  return corners.flatMap(([x, y], i) => {
    const [x2, y2] = corners[(i + 1) % 4];
    return Array.from({ length: perSide }, (_, step) => {
      const t = step / perSide;
      return fromUtm(x + (x2 - x) * t, y + (y2 - y) * t, zone);
    });
  });
}

/** The upright box in a UTM zone round a box of longitudes and latitudes: how the server cuts its radar previews. */
export function utmBox([west, south, east, north]: Bounds, zone: number): Bounds {
  const steps = 16;
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const lon = west + ((east - west) * i) / steps;
    const lat = south + ((north - south) * i) / steps;
    points.push(toUtm(lon, south, zone), toUtm(lon, north, zone), toUtm(west, lat, zone), toUtm(east, lat, zone));
  }
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
