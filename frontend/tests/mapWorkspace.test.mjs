import assert from 'node:assert/strict';
import test from 'node:test';
import { setUiLang } from '../src/i18n/localise.ts';
import { dateRange } from '../src/utils/format.ts';
import { outlineOf, spotsOf } from '../src/components/map/workspace/spotRows.ts';
import { axisOf, monsoons, monthTicks, nearestTo, placeOn } from '../src/components/map/workspace/timelineAxis.ts';

test('the axis covers whole months in Bangladesh time and is never shorter than half a year', () => {
  const axis = axisOf(['2025-12-01T04:30:39Z', '2026-12-26T04:31:59Z', null, 'nonsense']);
  assert.equal(new Date(axis.start).toISOString(), '2025-11-30T18:00:00.000Z');
  assert.equal(new Date(axis.end).toISOString(), '2026-12-31T18:00:00.000Z');
  const short = axisOf(['2026-03-08T04:00:00Z']);
  assert.equal(Math.round((short.end - short.start) / 86_400_000 / 30.4), 6);
  assert.equal(axisOf([null, undefined]), null);
});

test('moments are placed in proportion to time and stay on the axis', () => {
  const axis = { start: 0, end: 1000 };
  assert.equal(placeOn(axis, 250), 25);
  assert.equal(placeOn(axis, 5000), 100);
  assert.equal(placeOn(axis, null), null);
  assert.equal(nearestTo([10, null, 60], 40), 2);
});

test('monsoon months are June to October, cut to the axis', () => {
  const spans = monsoons(axisOf(['2025-09-10T00:00:00Z', '2026-12-26T00:00:00Z']));
  assert.equal(spans.length, 2);
  assert.equal(new Date(spans[0].from).toISOString().slice(0, 10), '2025-08-31');
  assert.equal(new Date(spans[1].from).toISOString(), '2026-05-31T18:00:00.000Z');
  assert.equal(new Date(spans[1].to).toISOString(), '2026-10-31T18:00:00.000Z');
});

test('month names never run into each other and carry the year where it changes', () => {
  const axis = axisOf(['2025-12-01T04:00:00Z', '2026-12-26T00:00:00Z']);
  const ticks = monthTicks(axis, 330);
  const x = (t) => (330 * (t.at - axis.start)) / (axis.end - axis.start);
  for (let i = 1; i < ticks.length; i += 1) assert.ok(x(ticks[i]) - x(ticks[i - 1]) >= 66);
  assert.equal(ticks[0].at, axis.start);
  assert.deepEqual(ticks.map((t) => t.withYear).slice(0, 3), [true, true, false]);
  assert.ok(monthTicks(axis, 20).length <= 1);
});

test('a date range names the year once when both pictures share it', () => {
  assert.equal(dateRange('2026-05-05T04:27:01Z', '2026-12-26T04:31:59Z'), '5 May → 26 Dec 2026');
  assert.equal(dateRange('2025-11-29T04:27:01Z', '2026-03-08T04:31:59Z'), '29 Nov 2025 → 8 Mar 2026');
  assert.equal(dateRange(null, '2026-03-08T04:31:59Z'), '8 Mar 2026');
  assert.equal(dateRange('2026-03-08T04:31:59Z', 'nonsense'), '8 Mar 2026');
  assert.equal(dateRange(null, undefined), '');
  setUiLang('bn');
  assert.match(dateRange('2026-05-05T04:27:01Z', '2026-12-26T04:31:59Z'), /^৫ .+ → ২৬ .+ ২০২৬$/);
  setUiLang('en');
  // 20:00 UTC is already the next day in Dhaka
  assert.equal(dateRange(null, '2026-03-08T20:00:00Z'), '9 Mar 2026');
});

const square = (kind, m2, at = 89.6, role = 'candidate_parent') => ({
  type: 'Feature',
  properties: { class: kind, area_m2: m2, feature_role: role },
  geometry: { type: 'Polygon', coordinates: [[[at, 24.8], [at + 0.001, 24.8], [at + 0.001, 24.801], [at, 24.801], [at, 24.8]]] },
});

test('spots keep their number in the check, are sorted by size, and parts of spots are left out', () => {
  const shapes = {
    type: 'FeatureCollection',
    features: [
      square('possible_bare_or_built_fill', 9e6, 89.6, 'candidate_subclass'),
      square('possible_water_to_land_change', 200),
      square('possible_new_water_extent', 900),
      square('possible_water_to_land_change', 5000),
    ],
  };
  assert.deepEqual(spotsOf(shapes, 'loss').map((s) => s.index), [3, 1]);
  assert.deepEqual(spotsOf(shapes, 'all', false).map((s) => s.index), [1, 2, 3]);
  assert.deepEqual(spotsOf(null, 'all'), []);
  const [spot] = spotsOf(shapes, 'gain');
  assert.equal(spot.metres, 420);
  assert.match(outlineOf(spot, spot.metres), /^M[\d.]+ [\d.]+L.*Z$/);
});
