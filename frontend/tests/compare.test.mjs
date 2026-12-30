import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { clampShare, inMonsoon, openingShare, shareAfterKey, shareAt } from '../src/components/compare/dividerPlace.ts';
import { evenLine, paintWater } from '../src/components/compare/paint.ts';
import { edgeOf, fromMercator, fromUtm, sentinel2Tile, toMercator, toUtm, utmBox, utmZoneOf } from '../src/components/compare/projection.ts';
import { NotReadable, readBands, readDirectory, unpredict } from '../src/components/compare/tiff.ts';
import { eachDot, planWarp } from '../src/components/compare/warp.ts';

const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not within ${within} of ${b}`);

/** Known points, worked out with PROJ (pyproj). */
const KNOWN = [
  { lon: 89.6, lat: 24.86, zone: 45, e: 762720.4599, n: 2751953.0381, x: 9974226.3751, y: 2858558.5508 },
  { lon: 90.35, lat: 23.77, zone: 46, e: 229923.3332, n: 2631281.3605, x: 10057715.9932, y: 2725406.5486 },
  { lon: 90.35, lat: 23.77, zone: 45, e: 841467.1738, n: 2632789.451, x: 10057715.9932, y: 2725406.5486 },
  { lon: 88.02, lat: 21.6, zone: 45, e: 605582.0551, n: 2388899.6295, x: 9798341.5796, y: 2463567.6738 },
  { lon: 92.6, lat: 20.8, zone: 46, e: 458373.0947, n: 2300064.9489, x: 10308184.8475, y: 2368046.6396 },
];

test('UTM and Mercator agree with PROJ to a millimetre, both ways', () => {
  for (const p of KNOWN) {
    const [e, n] = toUtm(p.lon, p.lat, p.zone);
    near(e, p.e, 0.001, 'east');
    near(n, p.n, 0.001, 'north');
    const [lon, lat] = fromUtm(p.e, p.n, p.zone);
    near(lon, p.lon, 1e-8, 'longitude');
    near(lat, p.lat, 1e-8, 'latitude');
    const [x, y] = toMercator(p.lon, p.lat);
    near(x, p.x, 0.001, 'x');
    near(y, p.y, 0.001, 'y');
    const back = fromMercator(p.x, p.y);
    near(back[0], p.lon, 1e-8, 'longitude');
    near(back[1], p.lat, 1e-8, 'latitude');
  }
  assert.equal(utmZoneOf(89.6), 45);
  assert.equal(utmZoneOf(90.1), 46);
});

test('the corner of a Sentinel-2 square comes from its name', () => {
  assert.deepEqual(sentinel2Tile('S2C_MSIL2A_20260505T042701_R133_T45RYH_20260505T091411'), { zone: 45, left: 699960, top: 2800020, metres: 109800 });
  // the other squares over the watched places
  for (const [id, lon, lat] of [['x_T45QZG_x', 90.35, 23.77], ['x_T46QBM_x', 90.35, 23.77], ['x_T46QCK_x', 91.83, 22.35]]) {
    const tile = sentinel2Tile(id);
    const [e, n] = toUtm(lon, lat, tile.zone);
    assert.ok(e > tile.left && e < tile.left + tile.metres && n < tile.top && n > tile.top - tile.metres, `${id} holds ${lon}, ${lat}`);
  }
  assert.equal(sentinel2Tile('LC09_L2SP_138043_20260101_02_T1'), null);
});

test('the box of a radar preview is the one the server cuts', () => {
  // rasterio.warp.transform_bounds for the place of Sariakandi
  const box = utmBox([89.53, 24.81, 89.67, 24.91], 45);
  [755541.17747, 2746279.94414, 769905.50837, 2757630.20831].forEach((value, i) => near(box[i], value, 0.01, `side ${i}`));
});

/** Prediction of kind 3 as libtiff does it, for one row of tiles: bytes sorted by weight, then differences. */
function predict(floats, width, height, bands) {
  const inRow = width * bands;
  const out = new Uint8Array(inRow * height * 4);
  const word = new DataView(new ArrayBuffer(4));
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(inRow * 4);
    for (let i = 0; i < inRow; i++) {
      word.setFloat32(0, floats[y * inRow + i]);
      for (let b = 0; b < 4; b++) row[b * inRow + i] = word.getUint8(b);
    }
    for (let i = inRow * 4 - 1; i >= bands; i--) row[i] = (row[i] - row[i - bands]) & 255;
    out.set(row, y * inRow * 4);
  }
  return out;
}

const BANDS = ['before_mndwi', 'other', 'after_mndwi'];
const valueOf = (x, y, band) => Math.fround((band + 1) * (x - 3.25) + y * 0.125);

/** A GeoTIFF of 20 x 18 dots in tiles of 16, as the server writes them. */
function tinyTiff({ compression = 8 } = {}) {
  const [width, height, tile] = [20, 18, 16];
  const tiles = [];
  for (let ty = 0; ty < 2; ty++)
    for (let tx = 0; tx < 2; tx++) {
      const floats = new Float32Array(tile * tile * 3);
      for (let y = 0; y < tile; y++) for (let x = 0; x < tile; x++) for (let b = 0; b < 3; b++) floats[(y * tile + x) * 3 + b] = valueOf(tx * tile + x, ty * tile + y, b);
      tiles.push(deflateSync(predict(floats, tile, tile, 3)));
    }
  const names = `<GDALMetadata>${BANDS.map((n, i) => `<Item name="DESCRIPTION" sample="${i}" role="description">${n}</Item>`).join('')}</GDALMetadata>\0`;
  const doubles = (list) => new Uint8Array(new Float64Array(list).buffer);
  const longs = (list) => new Uint8Array(new Uint32Array(list).buffer);
  const shorts = (list) => new Uint8Array(new Uint16Array(list).buffer);
  const text = (t) => new TextEncoder().encode(t);
  let at = 8;
  const offsets = tiles.map((t) => {
    const here = at;
    at += t.length;
    return here;
  });
  const entries = [
    [256, 3, shorts([width])], [257, 3, shorts([height])], [258, 3, shorts([32, 32, 32])], [259, 3, shorts([compression])], [277, 3, shorts([3])], [284, 3, shorts([1])],
    [317, 3, shorts([3])], [322, 3, shorts([tile])], [323, 3, shorts([tile])], [324, 4, longs(offsets)], [325, 4, longs(tiles.map((t) => t.length))], [339, 3, shorts([3, 3, 3])],
    [33550, 12, doubles([10, 10, 0])], [33922, 12, doubles([0, 0, 0, 762000, 2752000, 0])], [34735, 3, shorts([1, 1, 0, 2, 1025, 0, 1, 1, 3072, 0, 1, 32645])],
    [42112, 2, text(names)], [42113, 2, text('-9999\0')],
  ];
  const size = { 2: 1, 3: 2, 4: 4, 12: 8 };
  const directory = at;
  let extra = directory + 2 + entries.length * 12 + 4;
  const total = extra + entries.reduce((sum, [, , bytes]) => sum + bytes.length, 0);
  const file = new Uint8Array(total);
  const view = new DataView(file.buffer);
  file.set([0x49, 0x49, 42, 0]);
  view.setUint32(4, directory, true);
  tiles.forEach((t, i) => file.set(t, offsets[i]));
  view.setUint16(directory, entries.length, true);
  entries.forEach(([tag, type, bytes], i) => {
    const p = directory + 2 + i * 12;
    view.setUint16(p, tag, true);
    view.setUint16(p + 2, type, true);
    view.setUint32(p + 4, bytes.length / size[type], true);
    if (bytes.length <= 4) file.set(bytes, p + 8);
    else {
      view.setUint32(p + 8, extra, true);
      file.set(bytes, extra);
      extra += bytes.length;
    }
  });
  return file.buffer;
}

test('the directory of a raster: size, place, zone and names of the bands', () => {
  const info = readDirectory(tinyTiff());
  assert.deepEqual([info.width, info.height, info.zone, info.left, info.top, info.dx, info.dy, info.nodata], [20, 18, 45, 762000, 2752000, 10, 10, -9999]);
  assert.deepEqual(info.bands, BANDS);
});

test('bands are read by name across tiles, and unknown names are left out', async () => {
  const file = tinyTiff();
  const info = readDirectory(file);
  let told = 0;
  const bands = await readBands(file, info, ['after_mndwi', 'before_vv_db', 'before_mndwi'], (share) => (told = share));
  assert.deepEqual(Object.keys(bands), ['after_mndwi', 'before_mndwi']);
  for (const [x, y] of [[0, 0], [15, 15], [16, 0], [19, 17], [3, 16]]) {
    assert.equal(bands.before_mndwi[y * 20 + x], valueOf(x, y, 0));
    assert.equal(bands.after_mndwi[y * 20 + x], valueOf(x, y, 2));
  }
  assert.equal(told, 1);
});

test('floating-point prediction is undone bit by bit', () => {
  const floats = Float32Array.from([1.5, -9999, 0.1, NaN, -0.62, 3e-9, 0, 1e30]);
  const [a, b] = unpredict(predict(floats, 2, 2, 2), 2, 2, 2, [0, 1]);
  assert.deepEqual([...a], [floats[0], floats[2], floats[4], floats[6]]);
  assert.deepEqual([...b], [floats[1], NaN, floats[5], floats[7]]);
});

test('files of another kind are refused instead of drawn wrongly', () => {
  assert.throws(() => readDirectory(tinyTiff({ compression: 5 })), NotReadable);
  assert.throws(() => readDirectory(new TextEncoder().encode('<!doctype html> not a picture').buffer), NotReadable);
});

test('every dot of the upright picture is taken from the right spot', () => {
  const grid = { zone: 45, left: 755000, top: 2758000, dx: 10.4, dy: 10.4, width: 900, height: 700 };
  const warp = planWarp(grid);
  const [west, south, east, north] = warp.bounds;
  const [x0, y0] = toMercator(west, south);
  const [x1, y1] = toMercator(east, north);
  let worst = 0;
  let count = 0;
  eachDot(warp, grid, (at, column, row) => {
    count++;
    if (at % 997) return;
    const x = x0 + (((at % warp.width) + 0.5) / warp.width) * (x1 - x0);
    const y = y1 - ((Math.floor(at / warp.width) + 0.5) / warp.height) * (y1 - y0);
    const [e, n] = toUtm(...fromMercator(x, y), 45);
    worst = Math.max(worst, Math.abs((e - grid.left) / grid.dx - 0.5 - column), Math.abs((grid.top - n) / grid.dy - 0.5 - row));
  });
  assert.ok(worst < 0.01, `off by ${worst} dots`);
  near(count / (900 * 700), 1, 0.01, 'share of dots');
  assert.equal(edgeOf(grid).length, warp.outline.length);
});

test('cloud becomes a grey veil and missing ground stays empty', () => {
  const grid = { zone: 45, left: 762000, top: 2752000, dx: 10, dy: 10, width: 40, height: 40 };
  const index = new Float32Array(1600).fill(0.7);
  const share = new Float32Array(1600).fill(0.9);
  for (let i = 0; i < 1600; i++) {
    if (i % 40 < 12) share[i] = -9999; // cloud in the west
    if (i % 40 > 28) index[i] = -9999; // no picture in the east
  }
  const warp = planWarp(grid);
  const dots = paintWater(index, share, grid, -9999, warp);
  const dot = (x) => [...dots.slice((20 * warp.width + x) * 4, (20 * warp.width + x) * 4 + 4)];
  const [cloud, water, nothing] = [dot(5), dot(20), dot(36)];
  assert.ok(cloud[3] > 0 && cloud[3] < 255 && Math.abs(cloud[0] - cloud[2]) < 12);
  assert.ok(water[3] === 255 && water[2] > water[0] + 30);
  assert.equal(nothing[3], 0);
});

test('the line follows the finger and the keys, and stays on the picture', () => {
  assert.equal(shareAt(500, 0, 100, 800), 50);
  assert.equal(shareAt(510, 10, 100, 800), 50);
  assert.equal(shareAt(-50, 0, 0, 800), 0);
  assert.equal(shareAt(10, 0, 0, 0), 50);
  assert.equal(shareAfterKey(50, 'ArrowLeft', false), 48);
  assert.equal(shareAfterKey(50, 'ArrowRight', true), 60);
  assert.equal(shareAfterKey(1, 'ArrowLeft', false), 0);
  assert.equal(shareAfterKey(30, 'Home', false), 0);
  assert.equal(shareAfterKey(30, 'End', false), 100);
  assert.equal(shareAfterKey(30, 'a', false), null);
  assert.equal(clampShare(130), 100);
});

test('the monsoon runs from June to October, Bangladesh time', () => {
  assert.equal(inMonsoon('2026-05-31T17:59:00Z'), false);
  assert.equal(inMonsoon('2026-05-31T18:30:00Z'), true);
  assert.equal(inMonsoon('2026-10-04T04:30:00Z'), true);
  assert.equal(inMonsoon('2026-12-26T04:30:00Z'), false);
  assert.equal(inMonsoon(undefined), null);
});

test('the line opens where both dates show enough', () => {
  const width = 10;
  const side = (seen) => {
    const dots = new Uint8ClampedArray(width * 4 * 4);
    for (let i = 0; i < width * 4; i++) dots[i * 4 + 3] = seen(i % width) ? 255 : 96;
    return dots;
  };
  const all = side(() => true);
  assert.equal(evenLine(all, all, width), null); // nothing speaks against the middle
  // both pictures begin right of the middle: the line goes halfway into them
  const east = side((x) => x >= 6);
  assert.equal(evenLine(east, east, width), 0.8);
  assert.equal(evenLine(side(() => false), all, width), null);
  assert.deepEqual([null, 65, 98, 3].map(openingShare), [50, 65, 75, 30]);
});
