/**
 * Flat map coordinates used by everything we draw: web-map pixels at zoom 10, counted from the middle of Bangladesh.
 * The classic engine (/bangladesh-map.js) prepares its rivers and borders in the same numbers, so its shapes and ours
 * can share one transform. Near zero, 32-bit numbers stay exact down to a fraction of a pixel at zoom 18.
 */
const TILE = 256;
const LEVEL = 10;
const SCALE = 2 ** LEVEL;
const WORLD = TILE * SCALE;
const EARTH = 40_075_016.686;

const worldX = (lng: number) => ((lng + 180) / 360) * WORLD;
const worldY = (lat: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD;
};
const X0 = worldX(90.35);
const Y0 = worldY(23.75);

export const flatX = (lng: number) => worldX(lng) - X0;
export const flatY = (lat: number) => worldY(lat) - Y0;
export const lngOf = (x: number) => ((x + X0) / WORLD) * 360 - 180;
export const latOf = (y: number) => {
  const n = Math.PI - (2 * Math.PI * (y + Y0)) / WORLD;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
};
/** Screen pixels per flat unit. */
export const pixelsPerUnit = (zoom: number) => 2 ** (zoom - LEVEL);
/** Flat units in one metre on the ground. */
export const unitsPerMetre = (lat: number) => WORLD / (EARTH * Math.cos((lat * Math.PI) / 180));

export type Box = [west: number, north: number, east: number, south: number];
export const meets = (a: Box, b: Box) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

/** Where the camera is: screen = flat * k + shift. */
export interface View {
  k: number;
  tx: number;
  ty: number;
  width: number;
  height: number;
  zoom: number;
  /** what is on screen, in flat units */
  box: Box;
}

export function viewOf(lat: number, lng: number, zoom: number, width: number, height: number): View {
  const k = pixelsPerUnit(zoom);
  const tx = width / 2 - flatX(lng) * k;
  const ty = height / 2 - flatY(lat) * k;
  return { k, tx, ty, width, height, zoom, box: [-tx / k, -ty / k, (width - tx) / k, (height - ty) / k] };
}

/** One shape in flat units. Areas are lists of rings (outer clockwise, holes the other way), lines lists of lines. */
export interface Shape {
  kind: 'area' | 'line' | 'point';
  parts: Float32Array[];
  box: Box;
}

function flatten(coords: number[][]): Float32Array {
  const out = new Float32Array(coords.length * 2);
  coords.forEach((c, i) => {
    out[i * 2] = flatX(c[0]);
    out[i * 2 + 1] = flatY(c[1]);
  });
  return out;
}

/** Turns a ring round when needed, so that holes stay holes when many areas are filled in one go. */
function turned(ring: Float32Array, outer: boolean): Float32Array {
  let area = 0;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) area += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
  if (area > 0 === outer) return ring;
  const back = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    back[i] = ring[n - 2 - i];
    back[i + 1] = ring[n - 1 - i];
  }
  return back;
}

export function shapeOf(geometry: any): Shape | null {
  const c = geometry?.coordinates;
  if (!Array.isArray(c) || !c.length) return null;
  const areas = (rings: number[][][]) => rings.filter((r) => r?.length > 2).map((r, i) => turned(flatten(r), i === 0));
  let kind: Shape['kind'];
  let parts: Float32Array[];
  if (geometry.type === 'Polygon') [kind, parts] = ['area', areas(c)];
  else if (geometry.type === 'MultiPolygon') [kind, parts] = ['area', c.flatMap(areas)];
  else if (geometry.type === 'LineString') [kind, parts] = ['line', [flatten(c)]];
  else if (geometry.type === 'MultiLineString') [kind, parts] = ['line', c.map(flatten)];
  else if (geometry.type === 'Point') [kind, parts] = ['point', [flatten([c])]];
  else if (geometry.type === 'MultiPoint') [kind, parts] = ['point', [flatten(c)]];
  else return null;
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    for (let i = 0; i < part.length; i += 2) {
      box[0] = Math.min(box[0], part[i]);
      box[1] = Math.min(box[1], part[i + 1]);
      box[2] = Math.max(box[2], part[i]);
      box[3] = Math.max(box[3], part[i + 1]);
    }
  }
  return Number.isFinite(box[0]) ? { kind, parts, box } : null;
}

export function addToPath(path: Path2D, shape: Shape) {
  for (const p of shape.parts) {
    path.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) path.lineTo(p[i], p[i + 1]);
    if (shape.kind === 'area') path.closePath();
  }
}

export function isInside(shape: Shape, x: number, y: number): boolean {
  let inside = false;
  for (const p of shape.parts) {
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
    }
  }
  return inside;
}

/** Distance from a spot to the lines, the edge or the points of a shape, in flat units. */
export function distanceTo(shape: Shape, x: number, y: number): number {
  let best = Infinity;
  for (const p of shape.parts) {
    if (p.length === 2 || shape.kind === 'point') {
      for (let i = 0; i < p.length; i += 2) best = Math.min(best, (p[i] - x) ** 2 + (p[i + 1] - y) ** 2);
      continue;
    }
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2];
      const dy = p[i + 1] - p[i - 1];
      const t = Math.max(0, Math.min(1, ((x - p[i - 2]) * dx + (y - p[i - 1]) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, (p[i - 2] + t * dx - x) ** 2 + (p[i - 1] + t * dy - y) ** 2);
    }
  }
  return Math.sqrt(best);
}

/** A spot that is certainly on the shape: for an area the middle of its widest crossing, for a line its middle. */
export function spotOn(shape: Shape): [x: number, y: number] {
  const [w, n, e, s] = shape.box;
  if (shape.kind === 'point') return [shape.parts[0][0], shape.parts[0][1]];
  if (shape.kind === 'line') {
    const p = shape.parts[0];
    const i = Math.floor(p.length / 4) * 2;
    return [p[i], p[i + 1]];
  }
  let best: [number, number] = [(w + e) / 2, (n + s) / 2];
  let widest = 0;
  for (const share of [0.5, 0.4, 0.6, 0.27, 0.73]) {
    const y = n + (s - n) * share;
    const cuts: number[] = [];
    for (const p of shape.parts) {
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        if (p[i + 1] > y !== p[j + 1] > y) cuts.push(((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]);
      }
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      if (cuts[i + 1] - cuts[i] > widest) {
        widest = cuts[i + 1] - cuts[i];
        best = [(cuts[i] + cuts[i + 1]) / 2, y];
      }
    }
  }
  return best;
}

/** West, south, east, north: the most that /bangladesh-map.js asks the server for. */
export const ASKED = [87.8, 20.3, 93, 26.8];

/** A part of the map whose rivers and canals were asked for. */
export interface AskedView {
  bbox: number[] | null; // west, south, east, north
  zoom: number;
}

/** Does this answer (or question) hold the whole view, at about the same zoom? Beyond the country nobody asks. */
export function holds(asked: AskedView | null | undefined, view: number[], zoom: number): boolean {
  const box = asked?.bbox;
  if (!box || Math.abs(zoom - asked.zoom) >= 0.85) return false;
  const [west, south, east, north] = ASKED;
  return box[0] <= Math.max(west, view[0]) && box[1] <= Math.max(south, view[1]) && box[2] >= Math.min(east, view[2]) && box[3] >= Math.min(north, view[3]);
}
