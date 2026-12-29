import assert from 'node:assert/strict';
import test from 'node:test';
import { bankRiskReasonsHTML } from '../src/components/map/bankRiskReasons.ts';
import { featureInsidePoint, pictureDate, strongPondWarnings } from '../src/utils/format.ts';

const strip = {
  p_retreat_gt50m_pct: 48.2, unet_strip_probability: 0.71, recent_span_m: 212.4, mean_yearly_move_m: 64.0,
  risk_reasons: [{ key: 'span', logit: 1.1 }, { key: 'char', logit: 0.4 }],
};

test('names the reasons with their values in English and Bangla', () => {
  const en = bankRiskReasonsHTML(strip, 'en');
  assert.match(en, /Why flagged/);
  assert.match(en, /Moved 212 m over the last 4 years/);
  assert.match(en, /Edge of a char/);
  const bn = bankRiskReasonsHTML(strip, 'bn');
  assert.match(bn, /কেন চিহ্নিত/);
  assert.match(bn, /২১২ মিটার/);
});

test('says nothing stands out when no reason, and stays silent for old or unscored strips', () => {
  assert.match(bankRiskReasonsHTML({ ...strip, risk_reasons: [] }, 'en'), /no single factor/);
  assert.equal(bankRiskReasonsHTML({ p_retreat_gt50m_pct: 30 }, 'en'), '');
  assert.equal(bankRiskReasonsHTML({ ...strip, p_retreat_gt50m_pct: null }, 'en'), '');
  assert.doesNotMatch(bankRiskReasonsHTML({ ...strip, risk_reasons: [{ key: '<script>' }] }, 'en'), /script/);
});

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
