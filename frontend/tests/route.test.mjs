import assert from 'node:assert/strict';
import test from 'node:test';
import { readRoute, writeRoute } from '../src/state/route.ts';
import { routeOfLink } from '../src/state/sharedLink.ts';

test('every screen can be opened from its address, and writes the same address again', () => {
  for (const address of ['#/', '#/globe', '#/map/sariakandi', '#/compare/chaktai', '#/area', '#/area/5.1.2', '#/area/place:sariakandi', '#/review/arial_beel', '#/hydrology/kazipur', '#/community/bd_24-86_89-60', '#/ops/sariakandi']) {
    assert.equal(writeRoute(readRoute(address)), address);
  }
});

test('the opening screens name no place', () => {
  assert.deepEqual(readRoute('#/globe/sariakandi'), { stage: 'globe', place: null });
  assert.equal(writeRoute({ stage: 'hero', place: 'sariakandi' }), '#/');
});

test('an unknown or damaged address opens something useful instead of failing', () => {
  assert.deepEqual(readRoute(''), { stage: 'hero', place: null });
  assert.deepEqual(readRoute('#/nonsense/sariakandi'), { stage: 'hero', place: null });
  assert.deepEqual(readRoute('#/map/%E0%A4%A'), { stage: 'map', place: null });
  assert.deepEqual(readRoute('#/map/<script>'), { stage: 'map', place: null });
  assert.deepEqual(readRoute('#/map/sariakandi?from=mail'), { stage: 'map', place: 'sariakandi' });
});

test('a link that somebody sent opens the same page here', () => {
  assert.equal(routeOfLink('?place=sariakandi'), '#/map/sariakandi');
  assert.equal(routeOfLink('?place=chaktai&tab=review&lang=bn'), '#/review/chaktai');
  assert.equal(routeOfLink('?tab=area&area=5.1.2'), '#/area/5.1.2');
  assert.equal(routeOfLink('?area=place%3Asariakandi'), '#/area/place:sariakandi');
  assert.equal(routeOfLink('?place=<script>'), '#/map');
  assert.equal(routeOfLink('?lang=bn'), null);
  assert.equal(routeOfLink(''), null);
});
