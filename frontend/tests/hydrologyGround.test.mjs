import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { readHeightFile } from '../src/components/hydrology/ground/geotiff.ts';
import { colourRange, cutAlong, groundColour, heightScale, heightTicks, levelWater, trimEdges } from '../src/components/hydrology/ground/heights.ts';

/** A small GeoTIFF as rasterio writes it: float32, 16 x 16 tiles, deflate, floating point predictor. */
function tiff(width, height, valueAt, { bits = 32 } = {}) {
  const size = 16;
  const across = Math.ceil(width / size);
  const down = Math.ceil(height / size);
  const tiles = [];
  for (let ty = 0; ty < down; ty++) {
    for (let tx = 0; tx < across; tx++) {
      const raw = Buffer.alloc(size * size * 4);
      for (let y = 0; y < size; y++) {
        const row = Buffer.alloc(size * 4);
        for (let x = 0; x < size; x++) {
          const number = Buffer.alloc(4);
          const [px, py] = [tx * size + x, ty * size + y];
          number.writeFloatBE(px < width && py < height ? valueAt(px, py) : -9999);
          for (let b = 0; b < 4; b++) row[b * size + x] = number[b];
        }
        for (let i = row.length - 1; i > 0; i--) row[i] = (row[i] - row[i - 1]) & 255;
        row.copy(raw, y * size * 4);
      }
      tiles.push(deflateSync(raw));
    }
  }
  const tags = [[256, 3, [width]], [257, 3, [height]], [258, 3, [bits]], [259, 3, [8]], [277, 3, [1]], [317, 3, [3]], [322, 3, [size]], [323, 3, [size]], [324, 4, tiles.map(() => 0)], [325, 4, tiles.map((t) => t.length)], [339, 3, [3]], [33550, 12, [30, 30, 0]], [33922, 12, [0, 0, 0, 500000, 2700000, 0]], [42113, 2, [...Buffer.from('-9999\0')]]];
  const bytes = { 2: 1, 3: 2, 4: 4, 12: 8 };
  let extra = 8 + 2 + tags.length * 12 + 4;
  const reserve = (length) => {
    const at = extra;
    extra += length + (length % 2);
    return at;
  };
  const placed = tags.map(([tag, type, values]) => ({ tag, type, values, at: values.length * bytes[type] > 4 ? reserve(values.length * bytes[type]) : null }));
  const offsets = tiles.map((t) => reserve(t.length));
  placed.find((p) => p.tag === 324).values = offsets;
  const file = Buffer.alloc(extra);
  file.write('II', 0);
  file.writeUInt16LE(42, 2);
  file.writeUInt32LE(8, 4);
  file.writeUInt16LE(tags.length, 8);
  placed.forEach(({ tag, type, values, at }, i) => {
    const p = 10 + i * 12;
    file.writeUInt16LE(tag, p);
    file.writeUInt16LE(type, p + 2);
    file.writeUInt32LE(values.length, p + 4);
    if (at !== null) file.writeUInt32LE(at, p + 8);
    values.forEach((v, k) => {
      const to = (at ?? p + 8) + k * bytes[type];
      if (type === 12) file.writeDoubleLE(v, to);
      else if (type === 4) file.writeUInt32LE(v, to);
      else if (type === 3) file.writeUInt16LE(v, to);
      else file.writeUInt8(v, to);
    });
  });
  tiles.forEach((t, i) => t.copy(file, offsets[i]));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
}

test('heights come out of the file as they went in, over several tiles', async () => {
  const grid = await readHeightFile(tiff(40, 21, (x, y) => (x === 0 ? -9999 : x + y / 4 - 3)));
  assert.equal(grid.width, 40);
  assert.equal(grid.height, 21);
  assert.equal(grid.cell, 30);
  assert.equal(grid.north, 2700000);
  assert.ok(Number.isNaN(grid.values[0]));
  assert.equal(grid.values[1], -2);
  assert.equal(grid.values[20 * 40 + 39], 41);
});

test('other files are refused', async () => {
  await assert.rejects(readHeightFile(new TextEncoder().encode('{"detail":"no such file here"}').buffer));
  await assert.rejects(readHeightFile(tiff(16, 16, () => 1, { bits: 64 })));
});

test('blank edges are cut off and the corner moves along', () => {
  const values = Float32Array.from({ length: 400 }, (_, i) => (i % 20 < 2 || i >= 380 ? NaN : 5));
  const grid = trimEdges({ width: 20, height: 20, values, cell: 30, west: 1000, north: 2000 });
  assert.equal(grid.width, 18);
  assert.equal(grid.height, 19);
  assert.equal(grid.west, 1060);
  assert.equal(grid.north, 2000);
  assert.ok(!grid.values.includes(NaN));
});

test('perfectly level patches are water, sloping land is not, and small steps of a river are joined', () => {
  const width = 24;
  const values = Float32Array.from({ length: width * 9 }, (_, i) => {
    const x = i % width;
    if (x < 10) return 4;
    if (x < 12) return 3.9;
    if (x < 18) return 3.8;
    return 5 + x * 0.3;
  });
  const grid = { width, height: 9, values, cell: 30, west: 0, north: 0 };
  const water = levelWater(grid);
  const row = cutAlong(grid, water, 4);
  assert.ok(row.slice(0, 18).every((p) => p.water));
  assert.ok(row.slice(18).every((p) => !p.water));
  assert.equal(row[0].km, 0.015);
  const [from, to] = colourRange(grid, water);
  assert.ok(from > 9 && to < 13);
});

test('the scale starts at sea level near the coast and higher up in the north', () => {
  assert.deepEqual(heightScale(8.5, 28.9), { low: 0, high: 30, fromSea: true });
  assert.deepEqual(heightScale(-3, 28.8), { low: -3, high: 30, fromSea: true });
  assert.deepEqual(heightScale(38.5, 57.8), { low: 35, high: 60, fromSea: false });
  assert.deepEqual(heightTicks({ low: -3, high: 30, fromSea: true }), [0, 10, 20, 30]);
});

test('higher ground is always paler', () => {
  const light = [0, 4, 8, 12, 16, 20].map((m) => groundColour(m, 0, 20).reduce((a, b) => a + b));
  assert.deepEqual(light, [...light].sort((a, b) => a - b));
  assert.deepEqual(groundColour(-9, 0, 20), groundColour(0, 0, 20));
});
