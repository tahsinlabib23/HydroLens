import { direction, EARTH_METRES, type Vec3 } from './view.ts';

/** As stored in assets/globe/rivers.json: thousandths of a degree, each point as the step from the one before. */
export interface StoredRiver {
  id: string;
  /** 1: one of the rivers that make the delta. 2 and 3: their tributaries. */
  rank: number;
  /** the river it flows into, and the number of the point where they meet */
  joins: [string, number] | null;
  path: number[];
}

export interface River {
  id: string;
  rank: number;
  points: Vec3[];
  /** kilometres of river from each point to the sea */
  toSea: number[];
  /** kilometres from the source to each point */
  fromSource: number[];
}

const DELTA = direction(23.8, 90.3);
const between = (a: Vec3, b: Vec3) => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * EARTH_METRES) / 1000;

/**
 * Takes the small bends out of a river, which would only look ragged from this far away: each point becomes the
 * middle of its neighbours within 28 km. Around Bangladesh the line keeps to the river in the satellite picture.
 */
function calm(points: Vec3[]): Vec3[] {
  return points.map((point, i) => {
    if (i === 0 || i === points.length - 1) return point;
    const reach = between(point, DELTA) < 330 ? 5 : 28;
    const sum: Vec3 = [0, 0, 0];
    points.forEach((other) => {
      const weight = Math.max(0, 1 - between(point, other) / reach);
      sum[0] += other[0] * weight;
      sum[1] += other[1] * weight;
      sum[2] += other[2] * weight;
    });
    const length = Math.hypot(...sum);
    return [sum[0] / length, sum[1] / length, sum[2] / length];
  });
}

/**
 * Reads the rivers and measures the way to the sea along them. The light on the rivers follows that measure, so it
 * runs downstream only, and the light of two rivers arrives together where they meet.
 */
export function readRivers(stored: StoredRiver[]): River[] {
  const done = new Map<string, River>();
  for (const { id, rank, joins, path } of stored) {
    const raw: Vec3[] = [];
    let lon = 0;
    let lat = 0;
    for (let i = 0; i < path.length; i += 2) {
      lon += path[i] / 1000;
      lat += path[i + 1] / 1000;
      raw.push(direction(lat, lon));
    }
    const points = calm(raw);
    if (joins) points[points.length - 1] = done.get(joins[0])?.points[joins[1]] ?? points[points.length - 1];
    const fromSource = [0];
    for (let i = 1; i < points.length; i++) {
      fromSource.push(fromSource[i - 1] + between(points[i], points[i - 1]));
    }
    const length = fromSource[fromSource.length - 1];
    const rest = joins ? (done.get(joins[0])?.toSea[joins[1]] ?? 0) : 0;
    done.set(id, { id, rank, points, fromSource, toSea: fromSource.map((km) => rest + length - km) });
  }
  return [...done.values()];
}

/** Numbers per corner of the ribbon: point, point before, point after, side, km to the sea, km from the source, rank. */
export const RIBBON_FLOATS = 13;

/** All rivers as one strip of triangles; the graphics card gives it a width in pixels. */
export function riverRibbon(rivers: River[]): Float32Array {
  const out: number[] = [];
  for (const { points, toSea, fromSource, rank } of rivers) {
    const corner = (i: number, side: number) => {
      const before = points[Math.max(0, i - 1)];
      const after = points[Math.min(points.length - 1, i + 1)];
      out.push(...points[i], ...before, ...after, side, toSea[i], fromSource[i], rank);
    };
    // corners given twice make triangles without area: the jump from one river to the next
    if (out.length) {
      out.push(...out.slice(-RIBBON_FLOATS));
      corner(0, -1);
    }
    points.forEach((_, i) => {
      corner(i, -1);
      corner(i, 1);
    });
  }
  return new Float32Array(out);
}
