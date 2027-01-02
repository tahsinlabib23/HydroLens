import test from 'node:test';
import assert from 'node:assert/strict';
import { peopleRange } from '../src/components/map/peopleRange.ts';

test('people are shown as a rounded range', () => {
  assert.equal(peopleRange(306, 1135), 'about 300 to 1,100 people');
  assert.equal(peopleRange(181, 184), 'about 200 people');
  assert.equal(peopleRange(0, 43), 'up to about 40 people');
  assert.equal(peopleRange(0, 3), 'fewer than 10 people');
  assert.equal(peopleRange(0, 0), 'no people counted');
  assert.equal(peopleRange(null, null), 'number of people not known');
  assert.equal(peopleRange(306, 1135, 'bn'), 'প্রায় ৩০০ থেকে ১,১০০ জন মানুষ');
});
