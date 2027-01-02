import test from 'node:test';
import assert from 'node:assert/strict';
import { areaLike, inTen, lengthLike } from '../src/utils/everyday.ts';
import { answerSpeech, placeAnswer } from '../src/utils/placeAnswer.ts';
import { pickVoice, speechPieces } from '../src/utils/speech.ts';

const banks = { level: 'very_high', chance_pct: 72.7, worst: { lat: 24.9, lon: 89.6 }, stretches: 37, high_stretches: 32, people_low: 23, people_high: 117, last_year: 2026, less_sure: false };
const ponds = { strong: 2, weaker: 5, more_not_shown: false, strong_right_in_10: 7, weaker_right_in_10: 4, before: '2024-12-16', after: '2025-12-18' };
const check = { before: '2024-12-16', after: '2025-12-11', waterToLandHa: 3.5, landToWaterHa: 0, peopleNearChanges: 5230 };
const river = (over) => ({ module: 'charlife', ponds: null, banks: { ...banks, ...over } });
const canal = (over) => ({ module: 'canalwatch', banks: null, ponds: over === null ? null : { ...ponds, ...over } });

test('numbers are said with everyday things', () => {
  assert.equal(inTen(57), 'about 6 in 10');
  assert.equal(inTen(2), 'fewer than 1 in 10');
  assert.equal(inTen(99), 'more than 9 in 10');
  assert.equal(inTen(57, 'bn'), '১০টির মধ্যে প্রায় ৬টি');
  assert.equal(lengthLike(50), 'about half a football field');
  assert.equal(lengthLike(-7), 'about 10 steps');
  assert.equal(lengthLike(310), 'about 3 football fields end to end');
  assert.equal(areaLike(739.7), 'about 1,100 football fields');
  assert.equal(areaLike(739.7, 'bn'), 'প্রায় ১,১০০টি ফুটবল মাঠ');
  assert.equal(areaLike(0), '');
  assert.equal(areaLike(null), '');
});

test('a river place: risk, people, what to do', () => {
  const a = placeAnswer(river({}), null, 'en');
  assert.equal(a.tone, 'danger');
  assert.equal(a.title, 'Very high risk of erosion');
  assert.match(a.lines[0], /more than 50 m.*half a football field.*About 7 in 10 banks/);
  assert.equal(a.lines[1], 'Near all the high-risk banks here: about 20 to 100 people.');
  assert.match(a.note, /32 of the 37/);
  assert.match(placeAnswer(river({ high_stretches: 3, stretches: 49 }), null, 'en').title, /in a few spots/);
  assert.match(placeAnswer(river({ people_low: null, people_high: null }), null, 'en').lines[1], /do not know/);
  assert.match(placeAnswer(river({ less_sure: true }), null, 'en').note, /less sure/);
  assert.equal(placeAnswer(river({ level: 'low', chance_pct: 4, high_stretches: 0 }), null, 'en').tone, 'ok');
});

test('a canal place never says it is safe', () => {
  assert.match(placeAnswer(canal({}), check, 'en').lines[0], /^2 ponds or wetlands.*About 7 in 10/);
  assert.equal(placeAnswer(canal({}), check, 'en').lines[1], 'About 5,200 people live close to the changes seen here.');
  assert.match(placeAnswer(canal({ strong: 0, more_not_shown: true }), null, 'en').lines[0], /^At least 5/);
  const none = placeAnswer(canal({ strong: 0, weaker: 0 }), null, 'en');
  assert.equal(none.tone, 'unknown');
  assert.match(none.lines[0], /does not prove/);
  assert.match(placeAnswer(canal(null), check, 'en').lines[0], /about 5 football fields/);
  assert.match(placeAnswer(canal(null), null, 'en').lines[0], /no satellite check/);
});

test('Bangla says the same things, with no English left', () => {
  const cases = [river({}), river({ level: 'moderate' }), river({ level: 'low', chance_pct: 3 }), river({ people_high: null }), river({ people_high: 0, people_low: 0, less_sure: true }),
    canal({}), canal({ strong: 0, more_not_shown: true }), canal({ strong: 0, weaker: 0 }), canal(null), { module: 'charlife', banks: null, ponds: null }];
  for (const f of cases) for (const c of [check, null]) {
    const [en, bn] = [placeAnswer(f, c, 'en'), placeAnswer(f, c, 'bn')];
    assert.equal(bn.tone, en.tone);
    assert.equal(bn.lines.length, en.lines.length);
    assert.doesNotMatch(answerSpeech('সারিয়াকান্দি', bn, 'bn'), /[A-Za-z0-9]/);
  }
});

test('reading aloud: short pieces and the right voice', () => {
  assert.deepEqual(speechPieces('High risk. About 1.5 km.  What now? Go।'), ['High risk.', 'About 1.5 km.', 'What now?', 'Go।']);
  const voices = [{ lang: 'en-US' }, { lang: 'bn_IN' }, { lang: 'bn-BD' }];
  assert.equal(pickVoice(voices, 'bn').lang, 'bn-BD');
  assert.equal(pickVoice(voices.slice(0, 2), 'bn').lang, 'bn_IN');
  assert.equal(pickVoice([{ lang: 'en-US' }], 'bn'), null);
  assert.equal(pickVoice([], 'bn'), undefined);
});
