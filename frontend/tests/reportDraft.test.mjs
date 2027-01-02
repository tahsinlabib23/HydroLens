import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSpot, emptyDraft, hasContent, placeAround, readDraft, splitPair, stepOfError, toNumber } from '../src/components/community/report/draft.ts';
import { placeOnPicture, pointOf, roundLength, viewOfBox } from '../src/components/community/ground.ts';

const SARIAKANDI = { id: 'sariakandi', center: [24.86, 89.6], bbox: [89.53, 24.81, 89.67, 24.91] };
const CHAKTAI = { id: 'chaktai', center: [22.35, 91.83], bbox: [91.8, 22.32, 91.87, 22.38] };
const at = (lat, lng) => ({ lat: String(lat), lng: String(lng) });

test('a draft left by an earlier visit is read back; broken or foreign ones give an empty draft', () => {
  const today = '2026-12-29';
  const saved = { reporter: 'A', category: 'bare_fill', note: 'n', lat: '24.86', lng: '89.6', accuracyM: 12, seenDate: '2026-12-01', regionId: 'sariakandi' };
  assert.deepEqual(readDraft(JSON.stringify(saved), today), saved);
  for (const broken of [null, '', '{', '"text"', '7', 'null']) assert.deepEqual(readDraft(broken, today), emptyDraft(today));
  assert.equal(readDraft(JSON.stringify({ ...saved, seenDate: '2027-01-01' }), today).seenDate, today);
  assert.equal(hasContent(emptyDraft(today)), false);
  assert.equal(hasContent({ ...emptyDraft(today), note: '  ' }), false);
});

test('coordinates may be typed in Bangla, with a comma, or pasted as a pair', () => {
  assert.equal(toNumber('২৪.৮৬'), 24.86);
  assert.equal(toNumber('24,86'), 24.86);
  assert.equal(toNumber('24.86° N'), 24.86);
  assert.equal(toNumber(''), null);
  assert.equal(toNumber('here'), null);
  assert.deepEqual(splitPair('24.86, 89.60'), ['24.86', '89.60']);
  assert.deepEqual(splitPair('24.86,89.60'), ['24.86', '89.60']);
  assert.deepEqual(splitPair('24.86 89.60'), ['24.86', '89.60']);
  assert.equal(splitPair('24.86'), null);
});

test('a spot is checked against the box the server uses, 0.05 degrees wider than the place', () => {
  assert.equal(checkSpot(at('', ''), SARIAKANDI.bbox).state, 'none');
  assert.equal(checkSpot(at('24.86', ''), SARIAKANDI.bbox).state, 'unfinished');
  assert.equal(checkSpot(at(51.5, 0.1), SARIAKANDI.bbox).state, 'abroad');
  assert.equal(checkSpot(at(24.95, 89.6), SARIAKANDI.bbox).state, 'good');
  const far = checkSpot(at(25.11, 89.6), SARIAKANDI.bbox);
  assert.equal(far.state, 'far');
  assert.ok(Math.abs(far.km - 22.2) < 0.1);
  assert.equal(checkSpot(at(25.11, 89.6), null).state, 'good'); // without a box the server decides
  assert.equal(placeAround([SARIAKANDI, CHAKTAI], [22.35, 91.84])?.id, 'chaktai');
  assert.equal(placeAround([SARIAKANDI, CHAKTAI], [23.7, 90.4]), undefined);
});

test('what the server refuses leads to the right step', () => {
  assert.equal(stepOfError('Observation geometry is outside the approximate review envelope.'), 'place');
  assert.equal(stepOfError('Observation time cannot be in the future.'), 'words');
  assert.equal(stepOfError('bad_form'), 'words');
  assert.equal(stepOfError('too_many Too many requests. Please try again later.'), null);
  assert.equal(stepOfError('offline Cannot reach the HydroLens server. Check your connection and try again.'), null);
  assert.equal(stepOfError('অনেকবার অনুরোধ এসেছে। পরে আবার চেষ্টা করুন।'), null);
});

test('points lie on the picture where the map projection puts them', () => {
  const view = viewOfBox(SARIAKANDI.bbox, 1.2);
  const [x, y] = placeOnPicture(view, 1.2, [89.6, 24.86]);
  assert.ok(Math.abs(x - 0.5) < 1e-3 && Math.abs(y - 0.5) < 1e-3);
  for (const corner of [[89.53, 24.81], [89.67, 24.91]]) for (const part of placeOnPicture(view, 1.2, corner)) assert.ok(part > 0 && part < 1);
  assert.ok(placeOnPicture(view, 1.2, [89.6, 24.9])[1] < 0.5); // north is up
  assert.deepEqual(pointOf({ type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 4], [0, 0]]] }), [1, 2]);
  assert.equal(pointOf(null), null);
  assert.deepEqual([999, 480, 250, 40].map(roundLength), [500, 200, 200, 20]);
});

test('one number with a decimal comma is not taken for a pair', () => {
  assert.equal(splitPair('24,86'), null);
  assert.deepEqual(splitPair('24,86; 89,60'), ['24,86', '89,60']);
});
