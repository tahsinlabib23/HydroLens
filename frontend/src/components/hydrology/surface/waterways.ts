import type { LngLat } from '../../../state/useMapDrawing.ts';

export type Line = LngLat[];

/** One river or canal from OpenStreetMap: all pieces that carry the same name. */
export interface Waterway {
  key: string;
  kind: string;
  name: string;
  /** the name in the other script, when the map has one */
  nameEn: string;
  lines: Line[];
  /** how many separate entries on the map carry this name */
  pieces: number;
  metres: number;
}

const EARTH_M = 6_371_008.8;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

function metresBetween([x1, y1]: LngLat, [x2, y2]: LngLat): number {
  const a = Math.sin(rad(y2 - y1) / 2) ** 2 + Math.cos(rad(y1)) * Math.cos(rad(y2)) * Math.sin(rad(x2 - x1) / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(a)));
}
export const lineMetres = (line: Line) => line.slice(1).reduce((sum, point, i) => sum + metresBetween(line[i], point), 0);

const linesOf = (geometry: any): Line[] => {
  if (geometry?.type === 'LineString') return [geometry.coordinates];
  if (geometry?.type === 'MultiLineString') return geometry.coordinates;
  return [];
};
const allLines = (collection: any): Line[] => (collection?.features ?? []).flatMap((f: any) => linesOf(f.geometry)).filter((l: Line) => l.length > 1);

/** Every named waterway once, longest first, and what has no name added up by kind. */
export function waterwaysOf(collection: any): { named: Waterway[]; unnamed: Waterway[] } {
  const found = new Map<string, Waterway>();
  for (const feature of collection?.features ?? []) {
    const lines = linesOf(feature.geometry).filter((l) => l.length > 1);
    if (!lines.length) continue;
    const p = feature.properties ?? {};
    const kind = String(p.waterway || 'waterway');
    const name = String(p.name || p.name_en || '').trim();
    const key = name ? `${kind} ${name.toLowerCase()}` : `${kind} `;
    const entry = found.get(key) ?? { key, kind, name, nameEn: '', lines: [], pieces: 0, metres: 0 };
    entry.nameEn ||= String(p.name_en || '').trim();
    entry.lines.push(...lines);
    entry.pieces += 1;
    entry.metres += lines.reduce((sum, l) => sum + lineMetres(l), 0);
    found.set(key, entry);
  }
  const sorted = [...found.values()].sort((a, b) => b.metres - a.metres);
  return { named: sorted.filter((w) => w.name), unnamed: sorted.filter((w) => !w.name) };
}

/**
 * The course of a waterway turned so that it runs from left to right, in metres, with its size. All courses of a place
 * can then be drawn side by side at one scale.
 */
export function courseOf(lines: Line[]): { lines: Array<Array<[number, number]>>; wide: number; high: number } {
  const all = lines.flat();
  const lon0 = all.reduce((s, p) => s + p[0], 0) / all.length;
  const lat0 = all.reduce((s, p) => s + p[1], 0) / all.length;
  const flat = (p: LngLat): [number, number] => [rad(p[0] - lon0) * EARTH_M * Math.cos(rad(lat0)), -rad(p[1] - lat0) * EARTH_M];
  let [xx, yy, xy] = [0, 0, 0];
  for (const p of all) {
    const [x, y] = flat(p);
    xx += x * x;
    yy += y * y;
    xy += x * y;
  }
  const turn = -0.5 * Math.atan2(2 * xy, xx - yy);
  const turned = lines.map((l) =>
    l.map((p): [number, number] => {
      const [x, y] = flat(p);
      return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
    }),
  );
  const xs = turned.flat().map((p) => p[0]);
  const ys = turned.flat().map((p) => p[1]);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { lines: turned.map((l) => l.map(([x, y]): [number, number] => [x - left, y - top])), wide: Math.max(...xs) - left, high: Math.max(...ys) - top };
}

const nodeKey = ([x, y]: LngLat) => `${x.toFixed(7)},${y.toFixed(7)}`;

/**
 * Which stretches lie on the smaller side once one piece of a canal is taken out. Worked out from the same lines the
 * server used; `points` lets the caller compare the result with the server's own count. Null when nothing is cut off.
 */
export function cutOffPart(collection: any, piece: Line): { lines: Line[]; metres: number; points: [smaller: number, larger: number] } | null {
  const [from, to] = [nodeKey(piece[0]), nodeKey(piece[piece.length - 1])];
  const next = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!next.has(a)) next.set(a, new Set());
    next.get(a)!.add(b);
  };
  const lines = allLines(collection);
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [nodeKey(line[i - 1]), nodeKey(line[i])];
      if ((a === from && b === to) || (a === to && b === from)) continue;
      link(a, b);
      link(b, a);
    }
  }
  const reach = (start: string) => {
    const seen = new Set([start]);
    const open = [start];
    while (open.length) {
      for (const n of next.get(open.pop()!) ?? []) {
        if (seen.has(n)) continue;
        seen.add(n);
        open.push(n);
      }
    }
    return seen;
  };
  const one = reach(from);
  if (one.has(to)) return null;
  const other = reach(to);
  const [small, large] = one.size <= other.size ? [one, other] : [other, one];
  const cut: Line[] = [];
  for (const line of lines) {
    let run: Line = [];
    const end = () => {
      if (run.length > 1) cut.push(run);
      run = [];
    };
    line.forEach((point, i) => {
      const isPiece = i > 0 && [from, to].includes(nodeKey(point)) && [from, to].includes(nodeKey(line[i - 1])) && nodeKey(point) !== nodeKey(line[i - 1]);
      if (isPiece || !small.has(nodeKey(point))) end();
      if (small.has(nodeKey(point))) run.push(point);
    });
    end();
  }
  return { lines: cut, metres: cut.reduce((s, l) => s + lineMetres(l), 0), points: [small.size, large.size] };
}

/** About 40 m: a line that ends this close to the frame was cut there and goes on outside. */
const AT_EDGE = 0.0004;
/** Whether a stretch runs out of the watched area. Outside it the map was not read, so there may be another way round. */
export const leavesArea = (lines: Line[], [west, south, east, north]: [number, number, number, number]) =>
  lines.some((l) => l.some(([x, y]) => Math.min(x - west, east - x, y - south, north - y) < AT_EDGE));

/** Whether our own count of points agrees with the server's. The lines are cut at the frame, so a few may differ. */
export function agrees(mine: [number, number], servers: unknown): boolean {
  if (!Array.isArray(servers) || servers.length !== 2) return false;
  const theirs = servers.map(Number).sort((a, b) => a - b);
  return theirs.every((n, i) => Math.abs(n - mine[i]) <= Math.max(4, n * 0.03));
}
