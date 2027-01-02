import test from 'node:test';
import assert from 'node:assert/strict';
import { agrees, courseOf, cutOffPart, leavesArea, lineMetres, waterwaysOf } from '../src/components/hydrology/surface/waterways.ts';
import { extremes, readPeriods, ticksTo } from '../src/components/hydrology/memory/waterYears.ts';
import { horizonsForMap, lineLength, readForecast, yearRows } from '../src/components/hydrology/outlook/bankLine.ts';

const line = (coordinates, properties = {}) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { waterway: 'canal', ...properties } });
const collection = (...features) => ({ type: 'FeatureCollection', features });

test('pieces of one waterway are added up, longest first, and nameless ones are kept apart', () => {
  const { named, unnamed } = waterwaysOf(
    collection(
      line([[90.0, 23.0], [90.01, 23.0]], { name: 'খাল', name_en: 'Khal' }),
      line([[90.02, 23.0], [90.03, 23.0]], { name: 'খাল' }),
      line([[90.0, 23.1], [90.05, 23.1]], { name: 'Long', waterway: 'river' }),
      line([[90.0, 23.2], [90.01, 23.2]]),
      line([[90.0, 23.3]]),
    ),
  );
  assert.deepEqual(named.map((w) => [w.name, w.nameEn, w.pieces]), [['Long', '', 1], ['খাল', 'Khal', 2]]);
  assert.equal(unnamed.length, 1);
  // 0.01 degree of longitude at 23° north is about 1,024 m
  assert.ok(Math.abs(named[1].metres - 2047) < 5);
  assert.deepEqual(waterwaysOf(undefined), { named: [], unnamed: [] });
});

test('a course is turned level without changing its length', () => {
  const north = [[90, 23], [90, 23.02]];
  const course = courseOf([north]);
  assert.ok(course.high < 1);
  assert.ok(Math.abs(course.wide - lineMetres(north)) < 5);
});

test('closing a canal cuts off the side that has no other way round', () => {
  const [a, b, c, d, e] = [[90, 23], [90.01, 23], [90.02, 23], [90.02, 23.01], [90.03, 23]];
  const straight = collection(line([a, b, c, e]), line([c, d]));
  const cut = cutOffPart(straight, [a, b]);
  assert.deepEqual(cut.points, [1, 4]);
  const middle = cutOffPart(straight, [b, c]);
  assert.deepEqual(middle.points, [2, 3]);
  assert.deepEqual(middle.lines, [[a, b]]);
  // a ring: water can go round the other side
  assert.equal(cutOffPart(collection(line([b, c, d, b])), [b, c]), null);
});

test('a stretch that runs out of the watched area is told apart from a dead end', () => {
  const area = [90, 23, 90.1, 23.1];
  assert.equal(leavesArea([[[90.05, 23.05], [90.06, 23.0999]]], area), true);
  assert.equal(leavesArea([[[90.05, 23.05], [90.06, 23.06]]], area), false);
});

test('our own count is trusted only when it is close to the one of the server', () => {
  assert.equal(agrees([120, 667], [664, 123]), true);
  assert.equal(agrees([120, 667], [400, 387]), false);
  assert.equal(agrees([120, 667], undefined), false);
});

test('years without a clear view are gaps, not years without water', () => {
  const year = (period, coverage, share, ha) => ({ period, observed_coverage_percent: coverage, water_share_of_observed_percent: share, water_area_ha: ha, permanent_water_area_ha: 1, seasonal_water_area_ha: ha - 1 });
  const periods = readPeriods([year(1984, 0, null, 0), year(1990, 60, 20, 400), year(1991, 30, 50, 900), year(2000, 60, 30, 600), year(2010, 58, 10, 200)]);
  assert.deepEqual(periods.map((p) => p.seen), ['not', 'well', 'partly', 'well', 'well']);
  assert.equal(periods[0].water, null);
  const { most, least, last } = extremes(periods);
  // 1991 shows the most water, but only part of the place was seen
  assert.deepEqual([most.period, least.period, last.period], ['2000', '2010', '2010']);
  assert.equal(extremes(periods.slice(0, 3)), null);
});

test('axis steps are round and reach the top', () => {
  assert.deepEqual(ticksTo(9739), [0, 2500, 5000, 7500, 10000]);
  assert.deepEqual(ticksTo(0), [0, 1]);
});

const forecast = (extra = {}) => ({
  forecast_method: 'half_trend',
  transect_length_m: 1200,
  last_observed_position_m: 790,
  last_observed_period: '2026-03',
  horizons: [{ label: '1 year', horizon_years: 1, predicted_position_m: 814, projected_shift_m: 24, band_90_m: [724, 904], predicted_point_wgs84: [89.6, 24.8] }],
  ...extra,
});
const today = new Date(2026, 11, 30);

test('a fresh forecast with a distance goes to the map, counted from the last bank', () => {
  const read = readForecast(forecast(), today);
  assert.equal(read.old, false);
  const [mark] = horizonsForMap(read);
  assert.deepEqual([mark.predicted_shift_m, mark.lower_m, mark.upper_m, mark.predicted_coordinate_wgs84], [24, -66, 114, [89.6, 24.8]]);
});

test('an old bank or a method without a distance puts nothing on the map', () => {
  const old = readForecast(forecast({ last_observed_period: '2006' }), today);
  assert.equal(old.old, true);
  assert.deepEqual(horizonsForMap(old), []);
  assert.deepEqual(horizonsForMap(readForecast(forecast({ forecast_method: 'no_change' }), today)), []);
  // a bank without a date cannot be called fresh
  assert.equal(readForecast(forecast({ last_observed_period: null }), today).old, true);
  assert.equal(readForecast({ status: 'insufficient', horizons: [] }, today), null);
  assert.deepEqual(horizonsForMap(null), []);
});

test('every kind of satellite row is told apart, and only a clear bank has a position', () => {
  const observations = ['measured', 'water_spans_transect', 'ambiguous_multiple_edges', 'water_not_at_start', 'unobserved_before_edge'].map((status, i) => ({ year: 2000 + i, status, shoreline_position_m: 100 }));
  assert.deepEqual(yearRows({ measured: { observations } }).map((r) => [r.kind, r.at]), [['bank', 100], ['water', null], ['many', null], ['land', null], ['unseen', null]]);
  assert.deepEqual(yearRows({}), []);
});

test('the length of a drawn line', () => {
  assert.ok(Math.abs(lineLength([[89.61, 24.85], [89.62, 24.85]]) - 1010) < 3);
  assert.equal(lineLength([[89.61, 24.85]]), 0);
});

test('a horizon is counted from the last bank that was seen, and one that is over is marked', () => {
  const horizons = [['90 days', 0.25], ['1 year', 1], ['3 years', 3]].map(([label, horizon_years]) => ({ label, horizon_years, projected_shift_m: 10 }));
  const read = readForecast(forecast({ last_observed_period: '2025-12', horizons }), new Date('2027-01-10T00:00:00Z'));
  assert.deepEqual(read.horizons.map((h) => [h.due, h.passed]), [['2026-03', true], ['2026-12', true], ['2028-12', false]]);
  assert.deepEqual(horizonsForMap(read).map((h) => h.horizon_due), ['2028-12'], 'a date that is over is no outlook');
  const yearly = readForecast(forecast({ last_observed_period: '2026', horizons }), new Date('2027-01-10T00:00:00Z'));
  assert.deepEqual(yearly.horizons.map((h) => h.due), [null, null, null]);
});
