import { drawSatellite, satelliteAvailable } from '../satelliteFile';
import { addToPath, latOf, lngOf, meets, unitsPerMetre, type Box, type Shape } from './geo.ts';
import type { ObservedWater } from './observedWater.ts';
import { traceStreams, type GuideLine, type Streams, type StreamsQuestion } from './streams.ts';

/** Deep water swallows the red light: hardly any field does. */
const deep = (r: number, g: number) => g > 12 && r < g * 0.5;
/** Could this dot of our satellite picture be water? Bluish green: not bright like sand, not brown or leaf green like fields. */
const maybeWet = (r: number, g: number, b: number) => (g < 138 || (g < 200 && g - r > 34)) && r <= g - 3 && b >= g * 0.56 - (deep(r, g) ? 6 : 0) && b >= r * 0.84;
/** Asked of water that has left the mapped river. */
const surelyWet = (r: number, g: number, b: number) => deep(r, g) || (b >= g * 0.7 && g - r > 9);
const CALM_SHARE = 0.1;
const CALM = 6; // water is smooth; fields and villages change from dot to dot
/** A big river moves some hundred metres in the years between two drawings of the map, a small one hardly. */
const movedMetres = (squareKm: number) => Math.min(650, 40 + squareKm * 25);

/**
 * Water in a picture: smooth patches of its colour, and what of that colour joins them. It begins in a mapped river (`near` blue) and
 * may reach over its edge (`near` red), because rivers move.
 */
function findWater(d: Uint8ClampedArray, near: Uint8ClampedArray, cols: number, rows: number): Uint8Array {
  const wet = new Uint8Array(cols * rows); // 1 perhaps, 2 looked at
  const sure: number[] = [];
  for (let c = 0; c < wet.length; c++) {
    const p = c * 4;
    if (!near[p + 3] || d[p + 3] < 200 || !maybeWet(d[p], d[p + 1], d[p + 2])) continue;
    wet[c] = near[p + 2] > 127 || surelyWet(d[p], d[p + 1], d[p + 2]) ? 1 : 0;
  }
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      const c = y * cols + x;
      if (!wet[c] || (near[c * 4 + 2] < 128 && !deep(d[c * 4], d[c * 4 + 1]))) continue;
      let sum = 0;
      let squares = 0;
      let around = 0;
      for (let dy = -cols; dy <= cols; dy += cols) {
        for (let n = c + dy - 1; n <= c + dy + 1; n++) {
          const g = d[n * 4 + 1];
          sum += g;
          squares += g * g;
          around += wet[n] ? 1 : 0;
        }
      }
      if (around >= (deep(d[c * 4], d[c * 4 + 1]) ? 5 : 7) && squares / 9 - (sum / 9) ** 2 < CALM * CALM) sure.push(c);
    }
  }
  const calm = new Uint8Array(wet.length);
  for (const c of sure) calm[c] = 1;
  const water = new Uint8Array(wet.length);
  for (const start of sure) {
    if (wet[start] !== 1) continue;
    const patch = [start];
    wet[start] = 2;
    let calms = 0;
    for (let i = 0; i < patch.length; i++) {
      calms += calm[patch[i]];
      for (const n of [patch[i] - 1, patch[i] + 1, patch[i] - cols, patch[i] + cols]) {
        if (wet[n] !== 1) continue;
        wet[n] = 2;
        patch.push(n);
      }
    }
    if (calms > patch.length * CALM_SHARE) for (const c of patch) water[c] = 1; // else green fields with a smooth spot here and there
  }
  return water;
}

/**
 * Which cells of a part of the map hold river water: what the open check saw there; around it, water in our satellite
 * picture near a river that OpenStreetMap has as an area (`rivers`).
 */
export async function waterCells(box: Box, cols: number, rows: number, rivers: Array<{ shape: Shape; squareKm: number }>, observed: ObservedWater | null, signal: AbortSignal): Promise<Uint8Array | null> {
  if (!(await satelliteAvailable())) return null;
  const lat = latOf((box[1] + box[3]) / 2);
  const lng = lngOf((box[0] + box[2]) / 2);
  const metre = unitsPerMetre(lat);
  const cell = (box[2] - box[0]) / cols;

  const banks = document.createElement('canvas');
  const canvas = document.createElement('canvas');
  banks.width = canvas.width = cols;
  banks.height = canvas.height = rows;
  const near = banks.getContext('2d', { willReadFrequently: true })!;
  near.setTransform(1 / cell, 0, 0, 1 / cell, -box[0] / cell, -box[1] / cell);
  near.lineJoin = 'round';
  const shapes = rivers.filter(({ shape }) => meets(shape.box, box)).map(({ shape, squareKm }) => {
    const path = new Path2D();
    addToPath(path, shape);
    return { path, squareKm };
  });
  near.strokeStyle = '#f00';
  for (const { path, squareKm } of shapes) {
    near.lineWidth = movedMetres(squareKm) * 2 * metre;
    near.stroke(path);
  }
  near.fillStyle = '#00f';
  for (const { path } of shapes) near.fill(path);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  await drawSatellite(canvas, [lat, lng], (box[2] - box[0]) / metre, signal);
  if (signal.aborted) return null;
  const water = findWater(ctx.getImageData(0, 0, cols, rows).data, near.getImageData(0, 0, cols, rows).data, cols, rows);
  if (observed) {
    const { width, height } = observed.canvas;
    const [w, n, e, s] = observed.box;
    const cellX = (box[2] - box[0]) / cols;
    const cellY = (box[3] - box[1]) / rows;
    for (let y = 0; y < rows; y++) {
      const v = Math.floor(((box[1] + (y + 0.5) * cellY - n) / (s - n)) * height);
      if (v < 0 || v >= height) continue;
      for (let x = 0; x < cols; x++) {
        const u = Math.floor(((box[0] + (x + 0.5) * cellX - w) / (e - w)) * width);
        if (u < 0 || u >= width) continue;
        const seen = observed.seen[v * width + u];
        if (seen) water[y * cols + x] = seen === 2 ? 1 : 0;
      }
    }
  }
  return water;
}

/** Works the streams out beside the page, so that the map stays smooth; on the page where that is not possible. */
export class StreamFinder {
  private worker: Worker | null = null;
  private broken = false;
  private asked = 0;
  private waiting: ((streams: Streams | null) => void) | null = null;

  find(question: StreamsQuestion): Promise<Streams | null> {
    this.waiting?.(null); // only the newest question matters
    this.waiting = null;
    if (!this.worker && !this.broken) {
      try {
        this.worker = new Worker(new URL('./streams.worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = ({ data }) => {
          if (data.id !== this.asked) return;
          this.waiting?.(data.streams);
          this.waiting = null;
        };
      } catch {
        this.broken = true;
      }
    }
    const { worker } = this;
    if (!worker) return Promise.resolve(traceStreams(question));
    const id = ++this.asked;
    return new Promise((resolve) => {
      this.waiting = resolve;
      worker.onerror = () => {
        this.broken = true;
        this.worker = null;
        worker.terminate();
        if (this.waiting === resolve) resolve(traceStreams(question));
        this.waiting = null;
      };
      worker.postMessage({ id, question });
    });
  }

  destroy() {
    this.waiting?.(null);
    this.waiting = null;
    this.worker?.terminate();
    this.worker = null;
  }
}

/** Half the width of a mapped river or canal in metres, where the map does not give it. */
const HALF_WIDTH: Record<string, number> = { river: 32, tidal_channel: 14, canal: 7, stream: 4, drain: 2, ditch: 2 };

export function guideLine(points: Float32Array, kind: string, kilometres: number, lat: number, leastHalf: number, strokes: boolean): GuideLine {
  const half = Math.max(leastHalf, (HALF_WIDTH[kind] ?? 6) * unitsPerMetre(lat));
  return { points, weight: 1 + Math.min(kilometres, 200), half, river: kind === 'river', strokes };
}
