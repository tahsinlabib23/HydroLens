/**
 * Reads the server's height file in the browser: a GeoTIFF with one layer of 32-bit numbers in compressed tiles, as
 * rasterio writes it. Only that form is read; anything else is refused with an error.
 */
export interface HeightGrid {
  width: number;
  height: number;
  /** metres above sea level, row by row from the north-west corner; NaN where there is no value */
  values: Float32Array;
  /** width of one cell on the ground, metres */
  cell: number;
  /** the north-west corner in the file's own metres (UTM) */
  west: number;
  north: number;
}

const TAG = { width: 256, height: 257, bits: 258, compression: 259, samples: 277, predictor: 317, tileWidth: 322, tileHeight: 323, tileOffsets: 324, tileSizes: 325, format: 339, cell: 33550, corner: 33922, nodata: 42113 } as const;
const BYTES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8 };

function readTags(view: DataView, little: boolean) {
  const tags = new Map<number, number[]>();
  const start = view.getUint32(4, little);
  for (let i = 0; i < view.getUint16(start, little); i++) {
    const at = start + 2 + i * 12;
    const type = view.getUint16(at + 2, little);
    const count = view.getUint32(at + 4, little);
    const size = BYTES[type];
    if (!size) continue;
    const from = size * count <= 4 ? at + 8 : view.getUint32(at + 8, little);
    const values: number[] = [];
    for (let k = 0; k < count; k++) {
      const p = from + k * size;
      values.push(type === 12 ? view.getFloat64(p, little) : type === 3 ? view.getUint16(p, little) : size === 1 ? view.getUint8(p) : view.getUint32(p, little));
    }
    tags.set(view.getUint16(at, little), values);
  }
  return tags;
}

async function unzip(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Undoes the "floating point predictor": each row holds first all highest bytes, then all second bytes … as differences. */
function undoFloatPredictor(tile: Uint8Array, width: number, height: number): Float32Array {
  const out = new DataView(new ArrayBuffer(width * height * 4));
  const row = width * 4;
  for (let y = 0; y < height; y++) {
    const base = y * row;
    for (let i = 1; i < row; i++) tile[base + i] = (tile[base + i] + tile[base + i - 1]) & 255;
    for (let x = 0; x < width; x++) for (let b = 0; b < 4; b++) out.setUint8((y * width + x) * 4 + b, tile[base + b * width + x]);
  }
  return Float32Array.from({ length: width * height }, (_, i) => out.getFloat32(i * 4, false));
}

export async function readHeightFile(file: ArrayBuffer): Promise<HeightGrid> {
  const view = new DataView(file);
  const order = view.getUint16(0, false);
  const little = order === 0x4949;
  if ((!little && order !== 0x4d4d) || view.getUint16(2, little) !== 42) throw new Error('not a TIFF file');
  const tags = readTags(view, little);
  const one = (tag: number, otherwise = NaN) => tags.get(tag)?.[0] ?? otherwise;

  const width = one(TAG.width);
  const height = one(TAG.height);
  const tileWidth = one(TAG.tileWidth);
  const tileHeight = one(TAG.tileHeight);
  const compression = one(TAG.compression, 1);
  const predictor = one(TAG.predictor, 1);
  const offsets = tags.get(TAG.tileOffsets);
  const sizes = tags.get(TAG.tileSizes);
  const readable = one(TAG.bits) === 32 && one(TAG.format) === 3 && one(TAG.samples, 1) === 1 && [1, 8, 32946].includes(compression) && [1, 3].includes(predictor);
  if (!offsets || !sizes || !tileWidth || !tileHeight || !readable) throw new Error('this kind of TIFF is not read here');

  const nodata = Number.parseFloat(String.fromCharCode(...(tags.get(TAG.nodata) ?? [])));
  const values = new Float32Array(width * height).fill(NaN);
  const across = Math.ceil(width / tileWidth);
  await Promise.all(
    offsets.map(async (offset, i) => {
      if (!sizes[i]) return;
      const packed = new Uint8Array(file, offset, sizes[i]);
      const raw = compression === 1 ? packed.slice() : await unzip(packed);
      let tile: Float32Array;
      if (predictor === 3) tile = undoFloatPredictor(raw, tileWidth, tileHeight);
      else {
        const bytes = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
        tile = Float32Array.from({ length: tileWidth * tileHeight }, (_, k) => bytes.getFloat32(k * 4, little));
      }
      const left = (i % across) * tileWidth;
      const top = Math.floor(i / across) * tileHeight;
      for (let y = 0; y < Math.min(tileHeight, height - top); y++) {
        for (let x = 0; x < Math.min(tileWidth, width - left); x++) {
          const v = tile[y * tileWidth + x];
          if (v !== nodata) values[(top + y) * width + left + x] = v;
        }
      }
    }),
  );
  const corner = tags.get(TAG.corner) ?? [];
  return { width, height, values, cell: one(TAG.cell), west: corner[3] ?? NaN, north: corner[4] ?? NaN };
}
