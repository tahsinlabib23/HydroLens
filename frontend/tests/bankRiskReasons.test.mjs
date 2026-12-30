import assert from 'node:assert/strict';
import test from 'node:test';
import { featureInsidePoint, formatHectares, pictureDate, strongPondWarnings } from '../src/utils/format.ts';

test('comparisons are ordered by the picture date, not by when the check was run', () => {
  const march = { created_at: '2026-12-03T22:20:00', after_datetime: '2026-03-06T04:30:00' };
  const december = { created_at: '2026-12-03T22:13:32', after_datetime: '2026-12-01T04:31:41' };
  assert.deepEqual([march, december].sort((a, b) => pictureDate(b).localeCompare(pictureDate(a))), [december, march]);
  assert.equal(pictureDate({ created_at: 'x', after: { datetime: '2026-12-01' } }), '2026-12-01');
});

test('a label for a curved area sits on the area, not in the hollow beside it', () => {
  // a C shape: the middle of its box (90.5, 24.5) is outside it
  const ring = [[90, 24], [91, 24], [91, 24.2], [90.3, 24.2], [90.3, 24.8], [91, 24.8], [91, 25], [90, 25], [90, 24]];
  const at = featureInsidePoint({ geometry: { type: 'Polygon', coordinates: [ring] } });
  assert.ok(at.lng > 90 && at.lng < 91 && at.lat > 24 && at.lat < 25);
  assert.ok(at.lng < 90.3 || at.lat < 24.2 || at.lat > 24.8);
  // a square with a hole in the middle
  const square = [[90, 24], [91, 24], [91, 25], [90, 25], [90, 24]];
  const hole = [[90.2, 24.2], [90.8, 24.2], [90.8, 24.8], [90.2, 24.8], [90.2, 24.2]];
  const p = featureInsidePoint({ geometry: { type: 'Polygon', coordinates: [square, hole] } });
  assert.ok(!(p.lng > 90.2 && p.lng < 90.8 && p.lat > 24.2 && p.lat < 24.8));
  assert.equal(featureInsidePoint({ geometry: null }), null);
});

test('weaker pond warnings are held back and counted; a layer without tiers stays whole', () => {
  const f = (tier) => ({ properties: { tier } });
  const got = strongPondWarnings({ meta: { a: 1 }, features: [f('strong'), f('possible'), f('possible')] });
  assert.deepEqual([got.strong, got.weaker, got.layer.features.length, got.layer.meta.a], [1, 2, 1, 1]);
  assert.equal(strongPondWarnings({ features: [f(undefined)] }).weaker, 0);
  assert.deepEqual(strongPondWarnings(null), { layer: null, strong: 0, weaker: 0 });
});

test('an area reads the same whatever language the browser is set to', () => {
  const real = Number.prototype.toLocaleString;
  // a German browser: 1.234,6 for what the page writes as 1,234.6
  Number.prototype.toLocaleString = function (locale, options) {
    return real.call(this, locale ?? 'de-DE', options);
  };
  try {
    assert.equal(formatHectares(1234.56), '1,234.6 ha');
    assert.equal(formatHectares(4.351), '4.35 ha');
  } finally {
    Number.prototype.toLocaleString = real;
  }
  assert.equal(formatHectares(null), '—');
});
