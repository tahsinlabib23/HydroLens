/**
 * Reads the raster of a satellite check: a GeoTIFF as our own server writes it (canalwatchai/analysis.py). Little-endian,
 * tiles, all bands side by side in 32-bit floats, DEFLATE with floating-point prediction. Other files are refused.
 */
import type { UtmGrid } from './projection.ts';

export interface RasterInfo extends UtmGrid {
  /** names of the bands, in file order */
  bands: string[];
  nodata: number;
  tileWidth: number;
  tileHeight: number;
  offsets: number[];
  sizes: number[];
}

const TAG = {
  width: 256, height: 257, bits: 258, compression: 259, bands: 277, planar: 284, predictor: 317, tileWidth: 322, tileHeight: 323,
  offsets: 324, sizes: 325, format: 339, pixelSize: 33550, tiePoint: 33922, geoKeys: 34735, gdal: 42112, nodata: 42113,
} as const;
const SIZE_OF: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };
const DEFLATE = [8, 32946];
const PIXEL_IS_POINT = 2;

export class NotReadable extends Error {}

export function readDirectory(file: ArrayBuffer): RasterInfo {
  const view = new DataView(file);
  if (file.byteLength < 8 || view.getUint16(0) !== 0x4949 || view.getUint16(2, true) !== 42) throw new NotReadable('not a little-endian TIFF');
  const start = view.getUint32(4, true);
  const tags = new Map<number, number[] | string>();
  for (let i = 0; i < view.getUint16(start, true); i++) {
    const at = start + 2 + i * 12;
    const type = view.getUint16(at + 2, true);
    const count = view.getUint32(at + 4, true);
    const size = SIZE_OF[type];
    if (!size) continue;
    const from = size * count <= 4 ? at + 8 : view.getUint32(at + 8, true);
    if (from + size * count > file.byteLength) throw new NotReadable('the file is cut off');
    if (type === 2) {
      tags.set(view.getUint16(at, true), new TextDecoder().decode(new Uint8Array(file, from, count)).replace(/\0+$/, ''));
      continue;
    }
    const values = Array.from({ length: count }, (_, k) => {
      const p = from + k * size;
      return size === 1 ? view.getUint8(p) : size === 2 ? view.getUint16(p, true) : size === 4 ? view.getUint32(p, true) : view.getFloat64(p, true);
    });
    tags.set(view.getUint16(at, true), values);
  }
  const all = (tag: number) => (Array.isArray(tags.get(tag)) ? (tags.get(tag) as number[]) : []);
  const one = (tag: number) => all(tag)[0];

  const known =
    DEFLATE.includes(one(TAG.compression)) && one(TAG.predictor) === 3 && one(TAG.planar) === 1 &&
    all(TAG.bits).every((b) => b === 32) && all(TAG.format).every((f) => f === 3) && one(TAG.tileWidth) > 0;
  if (!known) throw new NotReadable('a kind of TIFF this page does not know');

  const names: string[] = [];
  for (const [, item, name] of String(tags.get(TAG.gdal) ?? '').matchAll(/<Item\b([^>]*)>([^<]*)<\/Item>/g)) {
    const band = /sample="(\d+)"/.exec(item);
    if (band && /role="description"/.test(item)) names[Number(band[1])] = name.trim();
  }

  const keys = all(TAG.geoKeys);
  const key = (id: number) => {
    for (let i = 4; i < keys.length; i += 4) if (keys[i] === id) return keys[i + 3];
    return undefined;
  };
  const epsg = key(3072) ?? 0;
  if (epsg < 32601 || epsg > 32660) throw new NotReadable('not in a northern UTM zone');
  const [dx, dy] = all(TAG.pixelSize);
  const [column, row, , east, north] = all(TAG.tiePoint);
  const half = key(1025) === PIXEL_IS_POINT ? 0.5 : 0;
  return {
    width: one(TAG.width),
    height: one(TAG.height),
    zone: epsg - 32600,
    dx,
    dy,
    left: east - (column + half) * dx,
    top: north + (row + half) * dy,
    bands: Array.from({ length: one(TAG.bands) }, (_, i) => names[i] ?? ''),
    nodata: Number(tags.get(TAG.nodata) ?? NaN),
    tileWidth: one(TAG.tileWidth),
    tileHeight: one(TAG.tileHeight),
    offsets: all(TAG.offsets),
    sizes: all(TAG.sizes),
  };
}

/**
 * Undoes TIFF's floating-point prediction (kind 3) for the wanted bands of one tile. A row of the file holds first the
 * highest byte of every number, then the second, and so on, and each byte is stored as the difference to the same band
 * one dot to the left. So a band can be read without touching the others.
 */
export function unpredict(raw: Uint8Array, width: number, height: number, bandCount: number, wanted: number[]): Float32Array[] {
  const inRow = width * bandCount;
  const out = wanted.map(() => new Float32Array(width * height));
  const word = new DataView(new ArrayBuffer(4));
  const bytes = new Uint8Array(word.buffer);
  const planes = new Uint8Array(width * 4);
  for (let y = 0; y < height; y++) {
    const row = y * inRow * 4;
    wanted.forEach((band, b) => {
      let sum = 0;
      for (let i = 0; i < width * 4; i++) {
        sum = (sum + raw[row + band + i * bandCount]) & 255;
        planes[i] = sum;
      }
      const target = out[b];
      for (let x = 0; x < width; x++) {
        bytes[0] = planes[x];
        bytes[1] = planes[x + width];
        bytes[2] = planes[x + 2 * width];
        bytes[3] = planes[x + 3 * width];
        target[y * width + x] = word.getFloat32(0);
      }
    });
  }
  return out;
}

async function inflate(packed: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The named bands as whole pictures. Bands that the file does not have are left out. */
export async function readBands(file: ArrayBuffer, info: RasterInfo, names: string[], onTile?: (share: number) => void): Promise<Record<string, Float32Array>> {
  const here = names.filter((name) => info.bands.includes(name));
  const places = here.map((name) => info.bands.indexOf(name));
  const whole = here.map(() => new Float32Array(info.width * info.height).fill(info.nodata));
  const across = Math.ceil(info.width / info.tileWidth);
  for (let t = 0; t < info.offsets.length; t++) {
    if (info.sizes[t] > 0) {
      const raw = await inflate(new Uint8Array(file, info.offsets[t], info.sizes[t]));
      const left = (t % across) * info.tileWidth;
      const top = Math.floor(t / across) * info.tileHeight;
      const wide = Math.min(info.tileWidth, info.width - left);
      const high = Math.min(info.tileHeight, info.height - top);
      unpredict(raw, info.tileWidth, info.tileHeight, info.bands.length, places).forEach((tile, b) => {
        for (let y = 0; y < high; y++) whole[b].set(tile.subarray(y * info.tileWidth, y * info.tileWidth + wide), (top + y) * info.width + left);
      });
    }
    onTile?.((t + 1) / info.offsets.length);
  }
  return Object.fromEntries(here.map((name, i) => [name, whole[i]]));
}
