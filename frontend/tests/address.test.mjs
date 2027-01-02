import assert from 'node:assert/strict';
import test from 'node:test';
import { readAddress, writeAddress } from '../src/utils/address.ts';
import { fitInside } from '../src/utils/photo.ts';
import { latinDigits, splitSpot, spotInBangladesh } from '../src/utils/numbers.ts';

test('an address opens the same place and section again', () => {
  for (const page of [{ place: 'chaktai', tab: 'review', area: '' }, { place: '', tab: 'area', area: '5.1.2' }, { place: 'sariakandi', tab: 'overview', area: '' }]) {
    assert.deepEqual(readAddress(writeAddress('', page)), page);
  }
  assert.equal(writeAddress('', { place: '', tab: 'overview', area: '' }), '');
});

test('unknown sections open the map, and the map choice stays while the language of a link goes', () => {
  assert.equal(readAddress('?tab=secret').tab, 'overview');
  assert.equal(readAddress('?area=5.1').tab, 'area');
  assert.equal(writeAddress('?map=classic&lang=bn&tab=ops', { place: '', tab: 'overview', area: '9' }), '?map=classic');
});

test('coordinates in Bangla digits are read; others are refused', () => {
  assert.equal(latinDigits('২২.৩৩৫২'), '22.3352');
  assert.deepEqual(spotInBangladesh('২২.৩৩৫২', ' ৯১.৮৪৭৫ '), [22.3352, 91.8475]);
  for (const [a, b] of [['', '91'], ['22.3', ''], ['abc', '91'], ['91.8', '22.3'], ['1e1', '91'], ['22.3.1', '91']]) assert.equal(spotInBangladesh(a, b), null);
  assert.deepEqual(splitSpot('২২.৩, ৯১.৮'), ['22.3', '91.8']);
  assert.equal(splitSpot('22.3'), null);
});

test('a large photo is made to fit, a small one keeps its size', () => {
  assert.deepEqual(fitInside(4000, 3000), [1600, 1200]);
  assert.deepEqual(fitInside(3000, 4000), [1200, 1600]);
  assert.deepEqual(fitInside(800, 600), [800, 600]);
  assert.deepEqual(fitInside(9000, 2), [1600, 1]);
});
