import assert from 'node:assert/strict';
import test from 'node:test';
import { flatX, flatY, latOf, lngOf } from '../src/components/map/engine/geo.ts';
import { dropPuddles, traceStreams } from '../src/components/map/engine/streams.ts';

const COLS = 120;
const ROWS = 60;
/** A river 20 cells wide from left to right, mapped as one line that is drawn from west to east. */
const question = (water, points = [-10, 30, 130, 30]) => ({
  west: 0, north: 0, cols: COLS, rows: ROWS, cell: 1, water, apart: 2, seed: 7,
  lines: [{ points: Float32Array.from(points), weight: 10, half: 3, river: true, strokes: true }],
});
const riverOf = (isWet) => Uint8Array.from({ length: COLS * ROWS }, (_, c) => (isWet(c % COLS, Math.floor(c / COLS)) ? 1 : 0));
const each = ({ points, starts }, use) => {
  for (let i = 0; i + 1 < starts.length; i++) use(points.subarray(starts[i] * 2, starts[i + 1] * 2));
};

test('map coordinates survive the way there and back', () => {
  assert.ok(Math.abs(lngOf(flatX(89.6)) - 89.6) < 1e-9);
  assert.ok(Math.abs(latOf(flatY(24.85)) - 24.85) < 1e-9);
});

test('strokes run in the direction of the mapped river and stay in the water', () => {
  const wet = (x, y) => y >= 20 && y < 40 && !(x > 50 && x < 70 && y > 26 && y < 34); // with a char in the middle
  const streams = traceStreams(question(riverOf(wet)));
  assert.ok(streams.starts.length > 6, 'several streams side by side');
  each(streams, (p) => {
    assert.ok(p[p.length - 2] > p[0], 'from west to east');
    for (let i = 0; i < p.length; i += 2) assert.ok(wet(Math.floor(p[i]), Math.floor(p[i + 1])), `dry at ${p[i]}, ${p[i + 1]}`);
  });
  assert.equal(streams.pace.length, streams.starts.length - 1);
});

test('a line drawn the other way turns the strokes round', () => {
  each(traceStreams(question(riverOf((_, y) => y >= 20 && y < 40), [130, 30, -10, 30])), (p) => assert.ok(p[p.length - 2] < p[0]));
});

test('without a picture the strokes follow the mapped line', () => {
  const streams = traceStreams(question(null));
  each(streams, (p) => {
    for (let i = 1; i < p.length; i += 2) assert.ok(Math.abs(p[i] - 30) <= 3);
  });
  assert.equal(streams.lines.starts.length, 2, 'the line itself is kept for drawing');
});

test('the old mapped line is left out where wide water is seen', () => {
  assert.equal(traceStreams(question(riverOf((_, y) => y >= 20 && y < 40))).lines.starts.length, 1);
});

test('puddles are not rivers', () => {
  const water = riverOf((x, y) => (x < 3 && y < 3) || y > 50);
  dropPuddles(water, COLS, 60);
  assert.equal(water[0], 0);
  assert.equal(water[55 * COLS], 1);
});

test('rivers and canals are asked for once per part of the map', async () => {
  const { holds } = await import('../src/components/map/engine/geo.ts');
  const asked = { bbox: [89.1, 24.5, 90.1, 25.2], zoom: 12 };
  assert.ok(holds(asked, [89.4, 24.7, 89.8, 25], 12.5), 'a small move needs no new answer');
  assert.ok(!holds(asked, [89.4, 24.7, 90.3, 25], 12), 'the view reaches beyond it');
  assert.ok(!holds(asked, [89.4, 24.7, 89.8, 25], 13), 'closer in the server gives more detail');
  assert.ok(!holds(null, [89.4, 24.7, 89.8, 25], 12));
  assert.ok(!holds({ bbox: null, zoom: 12 }, [89.4, 24.7, 89.8, 25], 12));
  // at the edge of the country the server gives less than the view shows: that is not asked for again and again
  assert.ok(holds({ bbox: [92.2, 21, 93, 21.9], zoom: 12 }, [92.5, 21.2, 93.4, 21.6], 12));
});
