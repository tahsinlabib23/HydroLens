import assert from 'node:assert/strict';
import test from 'node:test';
import { bankRiskReasonsHTML } from '../src/components/map/bankRiskReasons.ts';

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
