import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_MAP_ENGINE, chosenMapEngine } from '../src/components/map/mapEngine.ts';

test('the address can pick either map, anything else gets the default', () => {
  assert.equal(chosenMapEngine('?map=classic'), 'classic');
  assert.equal(chosenMapEngine('?map=leaflet'), 'leaflet');
  assert.equal(chosenMapEngine('?map=other'), DEFAULT_MAP_ENGINE);
  assert.equal(chosenMapEngine(''), DEFAULT_MAP_ENGINE);
});
