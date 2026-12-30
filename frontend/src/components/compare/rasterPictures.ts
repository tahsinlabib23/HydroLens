import type { Bounds } from './projection.ts';

export interface PaintedSide {
  dots: Uint8ClampedArray<ArrayBuffer>;
}
export interface ToWorker {
  url: string;
}
export type FromWorker =
  | { step: 'loading'; bytes: number; total: number }
  | { step: 'painting' }
  | { step: 'failed'; status: number; unreadable: boolean }
  | {
      step: 'done';
      width: number;
      height: number;
      bounds: Bounds;
      outline: Array<[number, number]>;
      metres: number;
      /** a better place for the line than the middle, as a share of the width, when one half has no picture */
      line: number | null;
      water: { before: PaintedSide | null; after: PaintedSide | null };
      radar: { before: PaintedSide | null; after: PaintedSide | null };
    };

/** One picture at its true place on the map. */
export interface PlacedPicture {
  canvas: HTMLCanvasElement;
  /** west, south, east, north in degrees */
  bounds: Bounds;
  /** the true outline in fractions of the box: a UTM square stands slightly askew on the map */
  outline: Array<[number, number]>;
  /** size of one dot on the ground */
  metres: number;
}
export interface Pair {
  before: PlacedPicture | null;
  after: PlacedPicture | null;
}
export interface RasterPictures {
  /** longitude of a better place for the line than the middle, when one half has no picture */
  line: number | null;
  water: Pair | null;
  radar: Pair | null;
}

export class RasterFailed extends Error {
  readonly status: number;
  readonly unreadable: boolean;
  constructor(status: number, unreadable: boolean) {
    super('raster failed');
    this.status = status;
    this.unreadable = unreadable;
  }
}

/** Puts dots on a canvas; the dots themselves can then be thrown away. */
export function canvasOf(dots: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.putImageData(new ImageData(dots, width, height), 0, 0);
  return canvas;
}

/**
 * Downloads the raster of a check and paints both dates, in a worker of its own. The worker ends with the job, so the
 * hundred megabytes it needs are given back at once; aborting ends it too.
 */
export function loadRaster(url: string, signal: AbortSignal, onProgress: (p: { bytes: number; total: number } | 'painting') => void): Promise<RasterPictures> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./raster.worker.ts', import.meta.url), { type: 'module' });
    const end = () => {
      worker.terminate();
      signal.removeEventListener('abort', stop);
    };
    const stop = () => {
      end();
      reject(new DOMException('stopped', 'AbortError'));
    };
    signal.addEventListener('abort', stop);
    worker.onerror = () => {
      end();
      reject(new RasterFailed(0, true));
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.step === 'loading') onProgress(data);
      else if (data.step === 'painting') onProgress('painting');
      else {
        end();
        if (data.step === 'failed') return reject(new RasterFailed(data.status, data.unreadable));
        const place = (side: PaintedSide | null): PlacedPicture | null =>
          side && { canvas: canvasOf(side.dots, data.width, data.height), bounds: data.bounds, outline: data.outline, metres: data.metres };
        const pair = (sides: { before: PaintedSide | null; after: PaintedSide | null }): Pair | null =>
          sides.before || sides.after ? { before: place(sides.before), after: place(sides.after) } : null;
        const [west, , east] = data.bounds;
        resolve({ line: data.line === null ? null : west + (east - west) * data.line, water: pair(data.water), radar: pair(data.radar) });
      }
    };
    if (signal.aborted) return stop();
    worker.postMessage({ url } satisfies ToWorker);
  });
}
