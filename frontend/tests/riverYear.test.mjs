import assert from 'node:assert/strict';
import test from 'node:test';
import { BOAT_COURSE, FAR_COURSE, groundAt, HOMESTEAD } from '../src/components/hero/scene/ground.ts';
import { emptyLook, lookAt, SEPTEMBER, seasonOf, shortestStep, wrapMonth } from '../src/components/hero/scene/season.ts';

const levels = Array.from({ length: 12 }, (_, m) => lookAt(m, emptyLook()).level);
const lowest = Math.min(...levels);
const highest = Math.max(...levels);

test('the opening month is September, in the monsoon', () => {
  assert.equal(SEPTEMBER, 8);
  assert.equal(seasonOf(SEPTEMBER), 'monsoon');
  assert.deepEqual([0, 3, 6, 9, 11].map(seasonOf), ['winter', 'hot', 'monsoon', 'after', 'winter']);
});

test('the year has no gap between December and January', () => {
  assert.equal(wrapMonth(12), 0);
  assert.equal(wrapMonth(-1), 11);
  assert.equal(shortestStep(11, 0), 1);
  assert.equal(shortestStep(0, 11), -1);
  assert.equal(shortestStep(8, 6), -2);
  const middle = lookAt(11.5, emptyLook()).level;
  assert.ok(Math.abs(middle - (levels[11] + levels[0]) / 2) < 1e-9);
});

test('the water is highest in the rains and lowest in the dry months', () => {
  assert.ok([6, 7].includes(levels.indexOf(highest)));
  assert.ok([1, 2].includes(levels.indexOf(lowest)));
});

test('the homestead stays dry in the highest water', () => {
  for (const dx of [-12, -6, 0, 6, 11]) assert.ok(groundAt(HOMESTEAD.x + dx, HOMESTEAD.z) > highest + 1, `ground ${dx} m from the middle`);
});

test('the boats have water under them even in the driest month', () => {
  for (const course of [BOAT_COURSE.slice(0, 8), FAR_COURSE])
    for (let i = 0; i < course.length - 1; i++)
      for (let t = 0; t <= 1; t += 0.05) {
        const x = course[i][0] + (course[i + 1][0] - course[i][0]) * t;
        const z = course[i][1] + (course[i + 1][1] - course[i][1]) * t;
        assert.ok(groundAt(x, z) < lowest - 0.45, `too shallow at ${x.toFixed(0)}, ${z.toFixed(0)}: ${groundAt(x, z).toFixed(2)}`);
      }
});

test('sandbars lie bare in the dry months and under water in the rains', () => {
  const top = groundAt(-12, -66);
  assert.ok(top > lowest + 0.4 && top < highest - 1);
});
