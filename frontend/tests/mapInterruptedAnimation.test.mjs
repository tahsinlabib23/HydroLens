import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(readFileSync(new URL('../../bangladesh-map.js', import.meta.url), 'utf8'), {
  window, performance, console, setTimeout, clearTimeout,
  requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
});

function movingMap() {
  const map = Object.create(window.CanalWatchMap.prototype);
  Object.assign(map, { center: [23.7, 90.4], zoom: 7, options: { minZoom: 5, maxZoom: 18 }, _viewAnim: null });
  map.scheduleRender = () => { map.redraws = (map.redraws || 0) + 1; };
  map._animateTo([24, 90], 12, 320);
  assert.equal(map._isInteracting, true);
  return map;
}

test('jumping elsewhere during an animation leaves the map settled, so background and names are drawn', () => {
  const map = movingMap();
  map.setView([23, 91], 10);
  assert.equal(map._isInteracting, false);
  assert.equal(map.zoom, 10);
  assert.ok(map.redraws > 0);
});

test('a new animation replaces the running one and is still marked as moving', () => {
  const map = movingMap();
  map._animateTo([25, 89], 9, 320);
  assert.equal(map._isInteracting, true);
});
