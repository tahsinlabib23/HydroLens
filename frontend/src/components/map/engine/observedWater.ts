import { flatX, flatY, type Box } from './geo.ts';

/**
 * The river as the later picture of a saved check shows it. The server's picture is made for a light map: here its water
 * becomes a clear deep teal, its land is left out so that the satellite picture shows, and its stripes ("not compared")
 * become a quiet hatch.
 */
export interface ObservedWater {
  canvas: HTMLCanvasElement;
  bounds: { west: number; south: number; east: number; north: number };
  box: Box;
  /** for each dot of the picture: 0 not known, 1 land, 2 water */
  seen: Uint8Array;
}

export async function readObservedWater(url: string, signal: AbortSignal): Promise<ObservedWater | null> {
  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const [west, south, east, north] = (res.headers.get('X-Bounds') || '').split(',').map(Number);
  if (![west, south, east, north].every(Number.isFinite) || west >= east) return null;
  const picture = await createImageBitmap(await res.blob());
  const canvas = document.createElement('canvas');
  const { width, height } = Object.assign(canvas, { width: picture.width, height: picture.height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture, 0, 0);
  picture.close();
  const pixels = ctx.getImageData(0, 0, width, height);
  const d = pixels.data;
  const seen = new Uint8Array(width * height);
  for (let i = 0; i < seen.length; i++) {
    const p = i * 4;
    const alpha = d[p + 3];
    if (!alpha) continue;
    if (alpha < 250) {
      const stripe = ((i % width) + Math.floor(i / width)) % 14 < 3;
      [d[p], d[p + 1], d[p + 2], d[p + 3]] = [255, 255, 255, stripe ? 92 : 16];
    } else if (d[p + 2] > d[p] + 20) {
      seen[i] = 2;
      [d[p], d[p + 1], d[p + 2], d[p + 3]] = [22, 124, 138, 112];
    } else {
      seen[i] = 1;
      d[p + 3] = 0;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return { canvas, bounds: { west, south, east, north }, box: [flatX(west), flatY(north), flatX(east), flatY(south)], seen };
}
