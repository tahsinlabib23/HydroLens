import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commonRange, lastAndYearBefore, readingsOf, wetSpans } from '../src/components/review/historyData.ts';
import { middleOf, boundsOf, boxIn, matrixFor, scaleBar, viewOf } from '../src/components/review/placeView.ts';
import { filmMonths, framesPlace, monthsBefore, pairProblem, radarFor, samePath, seasonGap, suggestPair, suggestRadar } from '../src/components/review/scenes.ts';
import { sentinel2Tile, toMercator, toUtm } from '../src/components/compare/projection.ts';

const scene = (datetime, cloud = 5, more = {}) => ({ id: datetime, collection: 'sentinel-2-l2a', datetime: `${datetime}Z`, cloud_cover: cloud, ...more });
const radar = (datetime) => scene(datetime, null, { collection: 'sentinel-1-rtc' });
const SARIAKANDI = [89.53, 24.81, 89.67, 24.91];

test('months are counted back on the calendar', () => {
  assert.equal(monthsBefore('2026-12-29', 12), '2025-12-29');
  assert.equal(monthsBefore('2026-03-31', 1), '2026-02-28');
  assert.equal(monthsBefore('2026-01-15', 6), '2025-07-15');
});

test('the film has every month, also those without pictures, by the calendar of Bangladesh', () => {
  const months = filmMonths([scene('2026-03-08T04:32:00'), scene('2025-12-31T19:00:00')]); // the second is 1 January in Dhaka
  assert.deepEqual(months.map((m) => m.key), ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(months.map((m) => m.scenes.length), [1, 0, 1]);
  assert.deepEqual(filmMonths([]), []);
});

test('the pair is refused for the reasons the server would give', () => {
  const [a, b] = [scene('2026-01-10T04:30:00'), scene('2026-12-16T04:30:00')];
  assert.equal(pairProblem(a, undefined), 'missing');
  assert.equal(pairProblem(b, a), 'order');
  assert.equal(pairProblem(a, scene('2026-01-10T04:42:00')), 'same-day');
  // 17:00 UTC and 19:00 UTC are two different days in Bangladesh
  assert.equal(pairProblem(scene('2026-01-10T17:00:00'), scene('2026-01-10T19:00:00')), null);
  assert.equal(pairProblem(a, radar('2026-12-16T12:00:00')), 'satellite');
  assert.equal(pairProblem(a, b), null);
  assert.equal(pairProblem(a, b, radar('2026-01-12T00:00:00')), 'radar-one');
  assert.equal(pairProblem(a, b, radar('2026-01-12T00:00:00'), radar('2026-12-16T12:00:00')), null);
  assert.equal(pairProblem(a, b, radar('2026-01-18T00:00:00'), radar('2026-12-16T12:00:00')), 'radar-far');
  const near = scene('2026-01-12T04:30:00');
  assert.equal(pairProblem(a, near, radar('2026-01-11T00:00:00'), radar('2026-01-11T12:00:00')), 'radar-close');
  assert.equal(pairProblem(a, near, radar('2026-01-12T00:00:00'), radar('2026-01-11T12:00:00')), 'radar-order');
});

test('radar for a photo: within five days, nearest first', () => {
  const found = radarFor(scene('2026-01-10T00:00:00'), [radar('2026-01-06T00:00:00'), radar('2026-01-16T00:00:01'), radar('2026-01-11T00:00:00')]);
  assert.deepEqual(found.map((r) => r.id), ['2026-01-11T00:00:00', '2026-01-06T00:00:00']);
});

test('the proposal takes clear pictures of the same season', () => {
  const pair = suggestPair([scene('2026-01-05T04:30:00'), scene('2026-12-26T04:30:00', 44), scene('2026-12-16T04:30:00', 4), scene('2026-06-10T04:30:00', 10), scene('2026-11-20T04:30:00', 1)], SARIAKANDI);
  assert.deepEqual(pair, { before: '2026-01-05T04:30:00', after: '2026-12-16T04:30:00' });
  assert.equal(suggestPair([scene('2026-01-05T04:30:00')], SARIAKANDI), null);
  assert.equal(suggestPair([scene('2026-01-05T04:30:00'), scene('2026-01-05T04:42:00')], SARIAKANDI), null);
});

test('radar pictures are proposed from one path, because another path shows the same bank differently', () => {
  const [evening, morning] = ['2026-12-28T12:04:46', '2026-03-16T00:03:42'].map(radar);
  assert.equal(samePath(evening, morning), false);
  assert.equal(samePath(evening, radar('2026-12-16T12:04:47')), true);
  assert.equal(samePath(radar('2026-12-16T23:59:30'), radar('2026-12-29T00:00:20')), true);
  assert.equal(suggestPair([morning, radar('2026-04-02T12:04:40'), evening], SARIAKANDI)?.before, '2026-04-02T12:04:40');
  // no older picture from the same path: still a proposal
  assert.equal(suggestPair([morning, evening], SARIAKANDI)?.before, morning.id);
  const one = suggestRadar([radar('2026-01-13T00:03:00'), radar('2026-01-15T12:04:00')], [radar('2026-12-21T12:13:00'), radar('2026-12-16T12:04:00')], SARIAKANDI);
  assert.deepEqual([one.before?.id, one.after?.id], ['2026-01-15T12:04:00', '2026-12-16T12:04:00']);
  const none = suggestRadar([morning], [], SARIAKANDI);
  assert.deepEqual([none.before?.id, none.after], [morning.id, null]);
});

test('seasons are compared round the year', () => {
  assert.equal(seasonGap('2025-12-25T00:00:00Z', '2026-12-25T00:00:00Z'), 0);
  assert.ok(seasonGap('2026-01-01T00:00:00Z', '2026-07-01T00:00:00Z') > 175);
  assert.equal(seasonGap(undefined, '2026-07-01T00:00:00Z'), 0);
});

test('a frame that ends inside the place is known', () => {
  assert.equal(framesPlace(scene('2026-01-05T04:30:00', 1, { bbox: [89, 24, 90, 25] }), SARIAKANDI), true);
  assert.equal(framesPlace(scene('2026-01-05T04:30:00', 1, { bbox: [89.6, 24, 90, 25] }), SARIAKANDI), false);
  assert.equal(framesPlace(scene('2026-01-05T04:30:00'), SARIAKANDI), true);
  // the path of 16 December 2026 ends aslant inside the place, although the box around it does not
  const cut = scene('2026-12-16T04:31:59', 4, { bbox: [89.46, 24.29, 90.08, 25.29] });
  assert.equal(framesPlace(cut, SARIAKANDI), true);
  assert.equal(framesPlace(cut, SARIAKANDI, 1.11), false);
  assert.equal(framesPlace(scene('2026-12-16T04:42:21', 4, { bbox: [88.97, 24.3, 90.08, 25.3] }), SARIAKANDI, 1.11), true);
});

test('a leaning radar strip that ends inside the place is known, and another path is proposed', () => {
  // real strips over the Teesta: the server measured that the first one shows 61% of the place
  const TEESTA = [89.04, 26.0, 89.18, 26.1];
  const at = (datetime, bbox) => ({ ...radar(datetime), bbox });
  const [edge, east, morning] = [[86.43, 25.2, 89.21, 27.12], [88.47, 25.27, 91.26, 27.19], [87.06, 25.6, 89.82, 27.52]];
  assert.equal(framesPlace(at('2026-12-21T12:12:59', edge), TEESTA), false);
  assert.equal(framesPlace(at('2026-12-28T12:04:46', east), TEESTA), true);
  assert.equal(framesPlace(at('2026-12-24T00:02:58', morning), TEESTA), true);
  const pair = suggestRadar([at('2026-01-12T12:13:37', edge), at('2026-01-10T12:04:50', east)], [at('2026-12-21T12:12:59', edge), at('2026-12-16T12:04:47', east)], TEESTA);
  assert.deepEqual([pair.before?.id, pair.after?.id], ['2026-01-10T12:04:50', '2026-12-16T12:04:47']);
});

test('the view holds the place and can be wider', () => {
  const place = boundsOf({ type: 'Polygon', coordinates: [[[89.53, 24.81], [89.67, 24.81], [89.67, 24.91], [89.53, 24.91], [89.53, 24.81]]] });
  assert.deepEqual(place, SARIAKANDI);
  const close = boxIn(viewOf(place, 4 / 3), place);
  assert.ok(close.x > 0 && close.y > 0 && close.x + close.width < 1 && close.y + close.height < 1);
  const wide = viewOf(place, 4 / 3, 40_000);
  assert.ok(boxIn(wide, place).width < 0.4);
  const bar = scaleBar(wide, 24.86);
  assert.equal(bar.km, 10);
  assert.ok(Math.abs(bar.share - 0.25) < 0.005);
  assert.equal(boundsOf(null), null);
});

test('a Sentinel-2 picture is laid where it belongs', () => {
  const tile = sentinel2Tile('S2B_MSIL2A_20261216T043159_R133_T45RYH_20261216T062859');
  const grid = { zone: tile.zone, left: tile.left, top: tile.top, dx: tile.metres / 1024, dy: tile.metres / 1024, width: 1024, height: 1024 };
  const view = viewOf(SARIAKANDI, 4 / 3, 40_000);
  const [a, b, c, d, e, f] = matrixFor(grid, view, 1200, 900, [89.6, 24.86]);
  // a corner of the place, found directly and through the picture's own dots
  for (const [lon, lat] of [[89.53, 24.91], [89.67, 24.81]]) {
    const [x, y] = toMercator(lon, lat);
    const wanted = [((x - view.west) / (view.east - view.west)) * 1200, ((view.north - y) / (view.north - view.south)) * 900];
    const [east, north] = toUtm(lon, lat, grid.zone);
    const [column, row] = [(east - grid.left) / grid.dx, (grid.top - north) / grid.dy];
    assert.ok(Math.abs(a * column + c * row + e - wanted[0]) < 0.5);
    assert.ok(Math.abs(b * column + d * row + f - wanted[1]) < 0.5);
  }
});

const month = (period, value, seen = 90, status = 'available') => ({ period, status, mndwi_mean: value, ndvi_mean: value === null ? null : 0.3, ndbi_mean: null, valid_coverage_percent: seen });

test('monthly readings keep their gaps and say why', () => {
  const readings = readingsOf([month('2026-05', 0.2), month('2026-06', null, 0, 'no_valid_pixels'), month('2026-07', null, 0, 'no_scene'), month('2026-08', 0.4, 30), month('2026-09', null, 0, 'catalog_unavailable')]);
  assert.deepEqual(readings.map((r) => r.gap), [null, 'cloud', 'no-picture', null, 'failed']);
  assert.deepEqual(readings.map((r) => r.weak), [false, false, false, true, false]);
  assert.deepEqual(wetSpans(readings), [[1, 4]]);
  assert.deepEqual(commonRange(readings), [-0.5, 0.5]);
  assert.deepEqual(commonRange(readingsOf([month('2026-05', -0.61)])), [-0.75, 0.75]);
  assert.deepEqual(readingsOf(undefined), []);
});

test('the latest solid reading is set against the same month a year before', () => {
  const found = lastAndYearBefore(readingsOf([month('2025-11', 0.3), month('2026-11', 0.1), month('2026-12', 0.5, 20)]), 'water');
  assert.equal(found.last.period, '2026-11');
  assert.equal(found.before.period, '2025-11');
  assert.equal(lastAndYearBefore([], 'water'), null);
});

test('the middle of a view is given back in degrees and true metres', () => {
  const { centre, metres } = middleOf(viewOf([89.5, 24.8, 89.7, 25], 4 / 3, 40_000));
  assert.ok(Math.abs(centre[0] - 24.9) < 0.001 && Math.abs(centre[1] - 89.6) < 1e-9);
  assert.ok(Math.abs(metres - 40_000) < 20);
});
