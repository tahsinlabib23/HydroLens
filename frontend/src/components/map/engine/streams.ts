/**
 * Lines along which the flow strokes glide. Pure sums without a screen, so they can run beside the page (streams.worker.ts).
 *
 * Which way: the direction in which OpenStreetMap draws each river and canal. That gives a direction along the mapped
 * line only, but the river moves, splits and joins. So the direction is spread from the lines over the water that the
 * satellite saw, and then made to fit the water: nothing may pass through a bank, and what flows into a spot must flow
 * out of it again. Blind side arms get no strokes, because the water there has no direction.
 */
export interface GuideLine {
  /** x, y, x, y … in flat units, in the direction of the flow */
  points: Float32Array;
  /** longer lines count more where two of them disagree */
  weight: number;
  /** half the width of the river or canal, in flat units */
  half: number;
  /** a river: its old mapped line is left out in the sand beside today's wide water, not only in the water itself */
  river: boolean;
  /** false: only its line is wanted, no strokes (streams and drains far out) */
  strokes: boolean;
}

export interface StreamsQuestion {
  /** the part of the map to fill, in flat units */
  west: number;
  north: number;
  cols: number;
  rows: number;
  /** size of a cell in flat units */
  cell: number;
  /** 1 where there is water; null when there is no picture to tell */
  water: Uint8Array | null;
  lines: GuideLine[];
  /** distance between two neighbouring streams, in cells */
  apart: number;
  seed: number;
}

export interface Streams {
  /** x, y … of all streams one after another, in flat units, evenly spaced */
  points: Float32Array;
  /** where each stream begins in `points` (in pairs), and the end of the last one */
  starts: Uint32Array;
  /** how fast the strokes glide on each stream, about 0.6 to 1.2: a matter of looks, not of measurement */
  pace: Float32Array;
  /** distance between two points of a stream, in flat units */
  step: number;
  /** what is left of the mapped lines where the picture shows no wide water: x, y …, where each piece begins, whose line it is */
  lines: { points: Float32Array; starts: Uint32Array; of: Uint16Array };
}

/** The same picture every time for the same question. */
function dice(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Joined patches of water; patches too small to be a river are taken out. */
export function dropPuddles(water: Uint8Array, cols: number, least: number) {
  const seen = new Uint8Array(water.length);
  const patch: number[] = [];
  for (let start = 0; start < water.length; start++) {
    if (!water[start] || seen[start]) continue;
    patch.length = 0;
    patch.push(start);
    seen[start] = 1;
    for (let i = 0; i < patch.length; i++) {
      const c = patch[i];
      const x = c % cols;
      for (const n of [x > 0 ? c - 1 : -1, x < cols - 1 ? c + 1 : -1, c - cols, c + cols]) {
        if (n >= 0 && n < water.length && water[n] && !seen[n]) {
          seen[n] = 1;
          patch.push(n);
        }
      }
    }
    if (patch.length < least) for (const c of patch) water[c] = 0;
  }
}

/** Spreads the direction of the lines over the cells around them, ever thinner, up to `levels` doublings away. */
function spread(lines: GuideLine[], q: StreamsQuestion, levels: number) {
  let cols = q.cols;
  let rows = q.rows;
  const grid = (n: number) => ({ x: new Float32Array(n), y: new Float32Array(n), w: new Float32Array(n), cols, rows });
  const first = grid(cols * rows);
  for (const line of lines) {
    const p = line.points;
    for (let i = 2; i < p.length; i += 2) {
      const ax = (p[i - 2] - q.west) / q.cell;
      const ay = (p[i - 1] - q.north) / q.cell;
      const dx = (p[i] - q.west) / q.cell - ax;
      const dy = (p[i + 1] - q.north) / q.cell - ay;
      const length = Math.hypot(dx, dy);
      if (!length || Math.max(ax, ax + dx) < 0 || Math.min(ax, ax + dx) >= cols || Math.max(ay, ay + dy) < 0 || Math.min(ay, ay + dy) >= rows) continue;
      const steps = Math.min(4000, Math.ceil(length * 2));
      for (let s = 0; s < steps; s++) {
        const x = Math.floor(ax + (dx * s) / steps);
        const y = Math.floor(ay + (dy * s) / steps);
        if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const c = y * cols + x;
        first.x[c] += (dx / length) * line.weight;
        first.y[c] += (dy / length) * line.weight;
        first.w[c] += line.weight;
      }
    }
  }
  const all = [first];
  for (let l = 0; l < levels; l++) {
    const fine = all[l];
    cols = Math.ceil(fine.cols / 2);
    rows = Math.ceil(fine.rows / 2);
    const coarse = grid(cols * rows);
    for (let y = 0; y < fine.rows; y++) {
      for (let x = 0; x < fine.cols; x++) {
        const from = y * fine.cols + x;
        const to = (y >> 1) * cols + (x >> 1);
        coarse.x[to] += fine.x[from];
        coarse.y[to] += fine.y[from];
        coarse.w[to] += fine.w[from];
      }
    }
    all.push(coarse);
  }
  // back down: a cell without a line of its own takes the direction of its wider surroundings, smoothly
  for (let l = levels - 1; l >= 0; l--) {
    const fine = all[l];
    const coarse = all[l + 1];
    for (let y = 0; y < fine.rows; y++) {
      const fy = Math.max(0, Math.min(coarse.rows - 1.001, y / 2 - 0.25));
      const y0 = Math.floor(fy);
      const y1 = Math.min(coarse.rows - 1, y0 + 1);
      for (let x = 0; x < fine.cols; x++) {
        const fx = Math.max(0, Math.min(coarse.cols - 1.001, x / 2 - 0.25));
        const x0 = Math.floor(fx);
        const x1 = Math.min(coarse.cols - 1, x0 + 1);
        const c = y * fine.cols + x;
        const share = 0.12; // the nearer line decides, the farther ones only smooth the change-over
        for (const [cx, cy, part] of [[x0, y0, (1 - fx + x0) * (1 - fy + y0)], [x1, y0, (fx - x0) * (1 - fy + y0)], [x0, y1, (1 - fx + x0) * (fy - y0)], [x1, y1, (fx - x0) * (fy - y0)]]) {
          const n = cy * coarse.cols + cx;
          const k = share * part;
          fine.x[c] += coarse.x[n] * k;
          fine.y[c] += coarse.y[n] * k;
          fine.w[c] += coarse.w[n] * k;
        }
      }
    }
  }
  return first;
}

/** The nearest flow to the wished one that respects the banks. Returns the velocity in the middle of each cell. */
function fitToBanks(water: Uint8Array, wish: { x: Float32Array; y: Float32Array }, cols: number, rows: number) {
  const across = new Float32Array((cols + 1) * rows); // through the left side of a cell
  const down = new Float32Array(cols * (rows + 1)); // through its upper side
  const cells: number[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const c = y * cols + x;
      if (!water[c]) continue;
      cells.push(c);
      if (x === 0) across[y * (cols + 1)] = wish.x[c];
      else if (water[c - 1]) across[y * (cols + 1) + x] = (wish.x[c] + wish.x[c - 1]) / 2;
      if (x === cols - 1) across[y * (cols + 1) + cols] = wish.x[c];
      if (y === 0) down[x] = wish.y[c];
      else if (water[c - cols]) down[c] = (wish.y[c] + wish.y[c - cols]) / 2;
      if (y === rows - 1) down[c + cols] = wish.y[c];
    }
  }
  const pressure = new Float32Array(cols * rows);
  const at = Int32Array.from(cells);
  const sides = new Uint8Array(at.length);
  const push = new Float32Array(at.length);
  for (let i = 0; i < at.length; i++) {
    const c = at[i];
    const x = c % cols;
    const y = (c - x) / cols;
    const side = y * (cols + 1) + x;
    sides[i] = (x === 0 || water[c - 1] ? 1 : 0) + (x === cols - 1 || water[c + 1] ? 1 : 0) + (y === 0 || water[c - cols] ? 1 : 0) + (y === rows - 1 || water[c + cols] ? 1 : 0);
    push[i] = across[side + 1] - across[side] + down[c + cols] - down[c];
  }
  // beyond the edge of the picture the pressure is 0: water may come in and leave there. Land never holds a value.
  for (let round = 0; round < 220; round++) {
    for (let i = 0; i < at.length; i++) {
      if (!sides[i]) continue;
      const c = at[i];
      const x = c % cols;
      const around = (x ? pressure[c - 1] : 0) + (x < cols - 1 ? pressure[c + 1] : 0) + (c >= cols ? pressure[c - cols] : 0) + (c + cols < pressure.length ? pressure[c + cols] : 0);
      pressure[c] += 1.86 * ((around - push[i]) / sides[i] - pressure[c]);
    }
  }
  const vx = new Float32Array(cols * rows);
  const vy = new Float32Array(cols * rows);
  for (const c of cells) {
    const x = c % cols;
    const y = (c - x) / cols;
    const side = y * (cols + 1) + x;
    const p = pressure[c];
    const west = x === 0 ? across[side] - p : water[c - 1] ? across[side] - (p - pressure[c - 1]) : 0;
    const east = x === cols - 1 ? across[side + 1] + p : water[c + 1] ? across[side + 1] - (pressure[c + 1] - p) : 0;
    const north = y === 0 ? down[c] - p : water[c - cols] ? down[c] - (p - pressure[c - cols]) : 0;
    const south = y === rows - 1 ? down[c + cols] + p : water[c + cols] ? down[c + cols] - (pressure[c + cols] - p) : 0;
    vx[c] = (west + east) / 2;
    vy[c] = (north + south) / 2;
  }
  return { vx, vy, cells };
}

const STEP = 1; // cells between two points of a stream
const MOST_TURN = 4.4; // a river does not run in circles; the sums sometimes do, in a dead corner
const STILL = 0.14; // below this share of the wished flow the water counts as standing

export function traceStreams(q: StreamsQuestion): Streams {
  const random = dice(q.seed);
  const { cols, rows } = q;
  const streams: number[][] = [];
  const pace: number[] = [];
  const water = q.water;

  const pieces: number[][] = [];
  const pieceOf: number[] = [];

  let nearWater: Uint8Array | null = null;
  if (water) {
    dropPuddles(water, cols, 60);
    const wish = spread(q.lines, q, 6);
    for (let c = 0; c < water.length; c++) {
      if (!water[c]) continue;
      const length = Math.hypot(wish.x[c], wish.y[c]);
      if (length < 1e-6) water[c] = 0; // no mapped river anywhere near: a lake, not a river
      else {
        wish.x[c] /= length;
        wish.y[c] /= length;
      }
    }
    const { vx, vy, cells } = fitToBanks(water, wish, cols, rows);
    const taken = new Uint8Array(cols * rows);
    const gap = Math.max(0, Math.round(q.apart) - 1);
    const at = (x: number, y: number): [number, number] | null => {
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows || !water[cy * cols + cx]) return null;
      const fx = Math.max(0, Math.min(cols - 1.001, x - 0.5));
      const fy = Math.max(0, Math.min(rows - 1.001, y - 0.5));
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const [ax, ay] = [fx - x0, fy - y0];
      const c = y0 * cols + x0;
      const mix = (v: Float32Array) => (v[c] * (1 - ax) + v[c + 1] * ax) * (1 - ay) + (v[c + cols] * (1 - ax) + v[c + cols + 1] * ax) * ay;
      const [mx, my] = [mix(vx), mix(vy)];
      return Math.hypot(mx, my) < STILL ? null : [mx, my];
    };
    const walk = (x: number, y: number, way: 1 | -1, out: number[]) => {
      let speed = 0;
      let turned = 0;
      let heading: number | null = null;
      for (let n = 0; n < 900; n++) {
        const v = at(x, y);
        if (!v) break;
        const m = Math.hypot(v[0], v[1]);
        const mid = at(x + (way * v[0] * STEP) / m / 2, y + (way * v[1] * STEP) / m / 2);
        if (!mid) break;
        const l = Math.hypot(mid[0], mid[1]);
        const now = Math.atan2(mid[1], mid[0]);
        if (heading !== null) turned += Math.atan2(Math.sin(now - heading), Math.cos(now - heading));
        heading = now;
        if (Math.abs(turned) > MOST_TURN) break;
        x += (way * mid[0] * STEP) / l;
        y += (way * mid[1] * STEP) / l;
        if (x < 0 || y < 0 || x >= cols || y >= rows) break;
        if (n > 3 && taken[Math.floor(y) * cols + Math.floor(x)] > 1) break; // runs into its neighbour
        out.push(x, y);
        speed += l;
      }
      return speed;
    };
    const mark = (p: number[]) => {
      for (let i = 0; i < p.length; i += 2) {
        const cx = Math.floor(p[i]);
        const cy = Math.floor(p[i + 1]);
        for (let y = cy - gap; y <= cy + gap; y++) {
          for (let x = cx - gap; x <= cx + gap; x++) {
            if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
            const c = y * cols + x;
            taken[c] = Math.max(taken[c], x === cx && y === cy ? 2 : 1);
          }
        }
      }
    };
    for (let tries = cells.length; tries > 0; tries--) {
      const c = cells[Math.floor(random() * cells.length)];
      if (taken[c]) continue;
      const x = (c % cols) + random();
      const y = Math.floor(c / cols) + random();
      const before: number[] = [];
      const after: number[] = [];
      const total = walk(x, y, -1, before) + walk(x, y, 1, after);
      const points: number[] = [];
      for (let i = before.length - 2; i >= 0; i -= 2) points.push(before[i], before[i + 1]);
      points.push(x, y, ...after);
      if (points.length < 24) {
        taken[c] = 1;
        continue;
      }
      mark(points);
      streams.push(points);
      pace.push(0.55 + 0.55 * Math.min(1, (total * 2) / points.length) + 0.2 * random());
    }

    // An old mapped line often crosses today's sand beside a big river: no strokes there, only over water that is seen.
    nearWater = new Uint8Array(cols * rows);
    const reach = 7;
    const sum = new Int32Array(cols * rows);
    for (let y = 0; y < rows; y++) {
      let run = -99;
      for (let x = 0; x < cols; x++) if (water[y * cols + x]) for (let k = Math.max(run + 1, x - reach); k <= Math.min(cols - 1, x + reach); k++) sum[y * cols + (run = k)] = 1;
    }
    for (let x = 0; x < cols; x++) {
      let run = -99;
      for (let y = 0; y < rows; y++) if (sum[y * cols + x]) for (let k = Math.max(run + 1, y - reach); k <= Math.min(rows - 1, y + reach); k++) nearWater[(run = k) * cols + x] = 1;
    }
  }

  // ---- narrow rivers and canals: a band along the mapped line
  q.lines.forEach((line, number) => {
    const p = line.points;
    const half = line.half / q.cell;
    const lanes = Math.max(1, Math.min(5, Math.round((2 * half) / Math.max(1, q.apart)) + 1));
    let run: number[] = [];
    const finish = () => {
      if (run.length >= 6) {
        pieces.push(run);
        pieceOf.push(number);
      }
      if (run.length >= 16 && line.strokes) {
        for (let lane = 0; lane < lanes; lane++) {
          const side = lanes === 1 ? 0 : ((lane / (lanes - 1)) * 2 - 1) * half * 0.72;
          const points: number[] = [];
          for (let i = 0; i < run.length; i += 2) {
            const a = Math.max(0, i - 4);
            const b = Math.min(run.length - 2, i + 4);
            const dx = run[b] - run[a];
            const dy = run[b + 1] - run[a + 1];
            const l = Math.hypot(dx, dy) || 1;
            points.push(run[i] - (dy / l) * side, run[i + 1] + (dx / l) * side);
          }
          streams.push(points);
          pace.push(0.65 + 0.35 * random());
        }
      }
      run = [];
    };
    let left = 0; // way to the next point, in cells
    for (let i = 2; i < p.length; i += 2) {
      const ax = (p[i - 2] - q.west) / q.cell;
      const ay = (p[i - 1] - q.north) / q.cell;
      const bx = (p[i] - q.west) / q.cell;
      const by = (p[i + 1] - q.north) / q.cell;
      const length = Math.hypot(bx - ax, by - ay);
      if (Math.max(ax, bx) < 0 || Math.min(ax, bx) >= cols || Math.max(ay, by) < 0 || Math.min(ay, by) >= rows) {
        finish();
        left = 0;
        continue;
      }
      for (; left < length; left += STEP) {
        const x = ax + ((bx - ax) * left) / length;
        const y = ay + ((by - ay) * left) / length;
        const inside = x >= 0 && y >= 0 && x < cols && y < rows;
        if (!inside || (line.river ? nearWater : water)?.[Math.floor(y) * cols + Math.floor(x)]) finish();
        else run.push(x, y);
      }
      left -= length;
    }
    finish();
  });

  const main = pack(streams, q);
  return { ...main, pace: Float32Array.from(pace), step: STEP * q.cell, lines: { ...pack(pieces, q), of: Uint16Array.from(pieceOf) } };
}

/** Many lists of points as two plain arrays, which travel fast from the worker to the page. */
function pack(all: number[][], q: StreamsQuestion) {
  const points = new Float32Array(all.reduce((n, s) => n + s.length, 0));
  const starts = new Uint32Array(all.length + 1);
  let offset = 0;
  all.forEach((s, i) => {
    starts[i] = offset / 2;
    for (let k = 0; k < s.length; k += 2) {
      points[offset++] = q.west + s[k] * q.cell;
      points[offset++] = q.north + s[k + 1] * q.cell;
    }
  });
  starts[all.length] = offset / 2;
  return { points, starts };
}
