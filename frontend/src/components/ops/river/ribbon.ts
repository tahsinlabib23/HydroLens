/** Geometry of the rivers drawn on the official desk: a line with a width at every point, and what runs beside it. */
export interface RiverPoint {
  x: number;
  y: number;
  /** half the width of the water here */
  half: number;
}

const f = (n: number) => n.toFixed(1);
const asLine = (points: Array<{ x: number; y: number }>) => points.map((p, i) => `${i ? 'L' : 'M'}${f(p.x)} ${f(p.y)}`).join('');

/** The points moved to one side: `share` of the half width, plus `gap` pixels. */
export function beside(points: RiverPoint[], side: 1 | -1, share: number, gap = 0): Array<{ x: number; y: number; nx: number; ny: number }> {
  return points.map((p, i) => {
    const before = points[Math.max(0, i - 1)];
    const after = points[Math.min(points.length - 1, i + 1)];
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    const length = Math.hypot(dx, dy) || 1;
    const nx = (-dy / length) * side;
    const ny = (dx / length) * side;
    const away = p.half * share + gap;
    return { x: p.x + nx * away, y: p.y + ny * away, nx, ny };
  });
}

/** The water as a closed shape. */
export const waterShape = (points: RiverPoint[]) => `${asLine([...beside(points, 1, 1), ...beside(points, -1, 1).reverse()])}Z`;

/** A line that follows the river at `share` of its half width: -1 and 1 are the edges, 0 is the middle. */
export const lineAlong = (points: RiverPoint[], share: number, gap = 0) => asLine(beside(points, share < 0 ? -1 : 1, Math.abs(share), gap));

/** The short strokes with which survey maps mark a bank, all on the land side, `every` pixels apart. */
export function bankStrokes(points: RiverPoint[], side: 1 | -1, gap: number, length: number, every: number): string {
  const line = beside(points, side, 1, gap);
  let path = '';
  let walked = 0;
  let next = every / 2;
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1];
    const b = line[i];
    const piece = Math.hypot(b.x - a.x, b.y - a.y);
    while (piece && walked + piece >= next) {
      const t = (next - walked) / piece;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      path += `M${f(x)} ${f(y)}l${f(b.nx * length)} ${f(b.ny * length)}`;
      next += every;
    }
    walked += piece;
  }
  return path;
}

/** A pool in the river: where it lies along the line, how far it reaches along it, and half its width. */
export interface Pool {
  at: number;
  reach: number;
  half: number;
}

const RISE = 1.25; // how gently a pool narrows into the river again

/** Half the width of the river at `at`, with its pools. */
export function widthAt(at: number, base: number, pools: Pool[]): number {
  let half = base;
  for (const pool of pools) half = Math.max(half, base + (pool.half - base) * Math.exp(-(((at - pool.at) / pool.reach) ** 2) * RISE));
  return half;
}

const PER_DOT = 104; // square pixels of water for one dot

/** A pool just large enough for `count` dots, longer than it is wide. */
export function poolFor(count: number, at: number, least: number): Pool & { rx: number; ry: number } {
  const ry = Math.sqrt((count * PER_DOT) / (Math.PI * 1.75));
  const rx = ry * 1.75;
  return { at, rx, ry, half: Math.max(least, ry + 9), reach: Math.max(least * 1.5, rx + 12) };
}

/** Evenly spread places for `count` dots in an oval, from the middle outwards. */
export function dotPlaces(count: number, rx: number, ry: number): Array<{ x: number; y: number }> {
  const TURN = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const r = count === 1 ? 0 : Math.sqrt((i + 0.5) / count);
    return { x: Math.cos(i * TURN) * r * rx, y: Math.sin(i * TURN) * r * ry };
  });
}

/** Points on a smooth bend from `a` to `b`; the handles say in which direction it leaves and arrives. */
export function bend(a: [number, number], h1: [number, number], h2: [number, number], b: [number, number], width: (t: number) => number, steps = 48): RiverPoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    const mix = (k: 0 | 1) => u ** 3 * a[k] + 3 * u * u * t * h1[k] + 3 * u * t * t * h2[k] + t ** 3 * b[k];
    return { x: mix(0), y: mix(1), half: width(t) };
  });
}

/** The same river running down instead of across. */
export const turned = (points: RiverPoint[]): RiverPoint[] => points.map((p) => ({ ...p, x: p.y, y: p.x }));
