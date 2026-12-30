/**
 * The shape of the land in the opening scene: a high bank on the left that the river is cutting away, a wide char on the
 * right, sandbars that only show in the dry months, and more chars towards the horizon. One height function feeds the
 * ground, the water depth, and everything that stands on the land. x to the right, z towards the viewer, metres.
 */

function hash(x: number, z: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const near = hash(xi, zi) * (1 - u) + hash(xi + 1, zi) * u;
  const far = hash(xi, zi + 1) * (1 - u) + hash(xi + 1, zi + 1) * u;
  return near * (1 - v) + far * v;
}
/** Uneven ground, 0 … 1. */
export const rough = (x: number, z: number) => noise(x, z) * 0.55 + noise(x * 2.13 + 7, z * 2.13) * 0.3 + noise(x * 4.7 + 13, z * 4.7) * 0.15;

export const smooth = (from: number, to: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** A shoreline as points [distance from the viewer, x], joined by a smooth line. */
function shoreline(points: Array<[number, number]>) {
  return (distance: number) => {
    let i = 1;
    while (i < points.length - 1 && points[i][0] < distance) i++;
    const [d0, x0] = points[i - 1];
    const [d1, x1] = points[i];
    const before = points[i - 2] ?? points[i - 1];
    const after = points[i + 1] ?? points[i];
    const t = Math.min(1, Math.max(0, (distance - d0) / (d1 - d0)));
    const s0 = ((x1 - before[1]) / (d1 - before[0])) * (d1 - d0);
    const s1 = ((after[1] - x0) / (after[0] - d0)) * (d1 - d0);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * x0 + (t3 - 2 * t2 + t) * s0 + (3 * t2 - 2 * t3) * x1 + (t3 - t2) * s1;
  };
}
const cutBank = shoreline([[0, -8.5], [12, -9.5], [22, -12], [45, -19.5], [70, -27], [100, -34], [138, -45], [175, -66], [215, -100], [270, -190], [700, -420]]);
const charShore = shoreline([[0, 44], [15, 33], [30, 26.5], [45, 25], [62, 27.5], [90, 33.5], [125, 45], [165, 68], [210, 120], [280, 260], [700, 420]]);

/** Edge of the high left bank at this depth of the picture, with the bites the river has taken out of it. */
export function bankEdge(z: number): number {
  const d = -z;
  return cutBank(d) + (rough(3.7, d * 0.11) - 0.5) * 4.2 + (rough(9.1, d * 0.47) - 0.5) * 1.5;
}
export const BANK_TOP = 4.5;
/** Where the homestead stands: a little higher than the land around it. */
export const HOMESTEAD = { x: -51, z: -104 };

interface Bar {
  x: number;
  z: number;
  rx: number;
  rz: number;
  top: number;
  /** wild plants per place, 0 bare sand … 1 */
  wild: number;
}
/** Chars and sandbars out in the river. The low ones are under water from June to October. */
const BARS: Bar[] = [
  { x: -12, z: -66, rx: 4.6, rz: 24, top: 0.95, wild: 0 },
  { x: 3, z: -150, rx: 9, rz: 40, top: 1.35, wild: 0 },
  { x: 7, z: -262, rx: 27, rz: 52, top: 3.4, wild: 0.9 },
  { x: -78, z: -330, rx: 34, rz: 60, top: 3.6, wild: 0.9 },
  { x: 82, z: -345, rx: 38, rz: 70, top: 3.5, wild: 0.8 },
  { x: 20, z: -440, rx: 60, rz: 34, top: 3.4, wild: 0.7 },
  { x: -190, z: -420, rx: 60, rz: 60, top: 3.6, wild: 0.8 },
];
export const FAR_BANK = -520;

/** The course of the main boat, [x, z]: out of the far haze, past the big char, and away to the right of the viewer. */
export const BOAT_COURSE: Array<[number, number]> = [[72, -270], [52, -190], [36, -128], [23.5, -86], [16.8, -58], [14.2, -42], [15.5, -27], [21, -13], [30, 0]];
/** The far boat goes back and forth between these two points. */
export const FAR_COURSE: Array<[number, number]> = [[-17, -118], [-37, -300]];

function barHeight(b: Bar, x: number, z: number, uneven: number): number {
  const u = (x - b.x) / b.rx;
  const v = (z - b.z) / b.rz;
  const inside = 1 - Math.sqrt(u * u + v * v) + (uneven - 0.5) * 0.7;
  return -3.4 + (b.top + 3.4) * smooth(-0.45, 0.5, inside) - (1 - smooth(0.2, 0.9, inside)) * 0.1;
}

/** Height of the ground, metres in the same scale as the water level. */
export function groundAt(x: number, z: number): number {
  const uneven = rough(x * 0.045 + 31, z * 0.03);
  const ripple = (rough(x * 0.4, z * 0.25) - 0.5) * 0.22;
  let h = -3.4 + uneven * 1.1;
  for (const b of BARS) if (Math.abs(x - b.x) < b.rx * 2 && Math.abs(z - b.z) < b.rz * 2) h = Math.max(h, barHeight(b, x, z, uneven) + ripple);

  // the big char on the right: a flat beach, then low dunes
  const inland = x - charShore(-z) - (uneven - 0.5) * 9;
  const beach = inland < 0 ? 1.95 + inland * 0.36 : 1.95 + inland * 0.075;
  h = Math.max(h, Math.min(beach, 3.1 + (uneven - 0.5) * 1.1) + ripple * smooth(-4, 6, inland) * 1.5);

  // the high bank on the left: flat on top, a sudden edge, a heap of fallen earth at its foot
  const behind = bankEdge(z) - x;
  const top = BANK_TOP + (uneven - 0.5) * 0.7 + smooth(16, 7, Math.hypot((x - HOMESTEAD.x) * 0.55, z - HOMESTEAD.z)) * 0.3;
  if (behind > 0) h = Math.max(h, 0.55 + (top - 0.55) * smooth(0.35, 1.5, behind));
  else h = Math.max(h, 0.55 + behind * (0.24 + uneven * 0.2) + ripple * 0.8);

  // the embankment on the far side of the river
  h = Math.max(h, -3.4 + 7.4 * smooth(FAR_BANK + 26, FAR_BANK - 18, z + (uneven - 0.5) * 50));
  return h;
}

/** How much grows on the ground here, 0 … 1. */
export function growthAt(x: number, z: number): number {
  const patch = rough(x * 0.09 + 50, z * 0.06 + 11);
  if (bankEdge(z) - x > 0.6) return 0.75 + patch * 0.4;
  const inland = x - charShore(-z);
  if (inland > -4) return smooth(3, 15, inland + (patch - 0.5) * 22) * 0.95;
  for (const b of BARS) {
    const r = Math.hypot((x - b.x) / b.rx, (z - b.z) / b.rz);
    if (r < 1) return b.wild * smooth(0.85, 0.45, r + (patch - 0.5) * 0.7);
  }
  return z < FAR_BANK ? 0.9 : 0;
}

/**
 * The ground is stored on a fan-shaped grid that opens away from the viewer, so that a step is about the same size on
 * screen everywhere. The water reads its depth from the same grid.
 */
export const FAN = { near: 5, far: 640, spread: 0.92, start: 9, cols: 360, rows: 320 } as const;
export const fanDistance = (v: number) => FAN.near * Math.pow(FAN.far / FAN.near, v);
export const fanHalfWidth = (distance: number) => distance * FAN.spread + FAN.start;
