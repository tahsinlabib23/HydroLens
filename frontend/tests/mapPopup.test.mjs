import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const window = {};
vm.runInNewContext(readFileSync(new URL('../../bangladesh-map.js', import.meta.url), 'utf8'), {
  window, performance, console, setTimeout, clearTimeout,
  requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
});
const makeMap = extra => Object.assign(Object.create(window.CanalWatchMap.prototype), { width: 600, height: 400, scheduleRender() {} }, extra);

test('a bank line answers the click where it crosses a change patch', () => {
  const map = makeMap({ layers: new Map(), lngLatToPixel: (x, y) => [x * 100, y * 100] });
  const layer = geometry => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry }] });
  map.setLayer('water-loss', layer({ type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] }), { zIndex: 60, popup: () => 'patch' });
  map.setLayer('bank-risk', layer({ type: 'LineString', coordinates: [[1, 0], [1, 2]] }), { zIndex: 36, clickOrder: 72, popup: () => 'bank' });
  assert.equal(map._hitTestGeoLayers(100, 100, 1, 1).popup, 'bank');
  assert.equal(map._hitTestGeoLayers(150, 100, 1.5, 1).popup, 'patch');
});

function boxAt(px, py, w, h, mapTopOnScreen) {
  const flags = {};
  const map = makeMap({
    container: mapTopOnScreen === undefined ? undefined : { getBoundingClientRect: () => ({ top: mapTopOnScreen }) },
    popupState: { lng: 0, lat: 0 }, lngLatToPixel: () => [px, py], popupBodyEl: { style: {} },
    popupEl: { hidden: false, offsetWidth: w, offsetHeight: h, style: {}, classList: { toggle: (k, on) => { flags[k] = on; } } },
  });
  map._positionPopup();
  const x = parseFloat(map.popupEl.style.left), y = parseFloat(map.popupEl.style.top);
  return { left: x - w / 2, right: x + w / 2, top: y - h, bottom: y, shifted: flags['is-shifted'] };
}

test('the info box stays inside the map', () => {
  assert.deepEqual(boxAt(300, 350, 300, 200), { left: 150, right: 450, top: 138, bottom: 338, shifted: false });
  for (const [px, py] of [[5, 5], [595, 395], [300, 40]]) {
    const b = boxAt(px, py, 300, 200);
    assert.ok(b.left >= 0 && b.right <= 600 && b.top >= 0 && b.bottom <= 400 && b.shifted, JSON.stringify(b));
  }
});

test('the info box stays on screen when the page is scrolled past the top or bottom of the map', () => {
  window.innerHeight = 500;
  const above = boxAt(300, 150, 300, 120, -100); // the top 100 px of the map are above the window
  assert.ok(above.top >= 100, JSON.stringify(above));
  const below = boxAt(300, 390, 300, 120, 250); // only the first 250 px of the map are on screen
  assert.ok(below.bottom <= 250, JSON.stringify(below));
});

test('an upazila shows the Bangla name of the nearest label, not of a namesake', () => {
  const map = makeMap({
    language: 'bn', basemap: { regions: [{ properties: { n: 'Kotwali', c: [90.4, 23.7] } }, { properties: { n: 'Nowhere', c: [90, 24] } }] },
    placeLabels: [{ kind: 'upazila', name_en: 'Kotwali', name_bn: 'দূরের', lon: 91.8, lat: 22.3 }, { kind: 'upazila', name_en: 'Kotwali', name_bn: 'কোতোয়ালী', lon: 90.41, lat: 23.7 }],
  });
  assert.equal(map._upazilaName(0), 'কোতোয়ালী');
  assert.equal(map._upazilaName(1), 'Nowhere');
  map.language = 'en';
  assert.equal(map._upazilaName(0), 'Kotwali');
});

test('a mapped canal is described in the page language', () => {
  const p = { n: 'Chaktai Khal', bn: 'চাক্তাই খাল', w: 'canal' };
  const map = makeMap({ language: 'bn' });
  assert.equal(map._waterText(p).tooltip, 'চাক্তাই খাল · খাল');
  assert.match(map._waterText(p, [3.456, 'km']).popup, /৩\.৪৬ কিমি/);
  assert.match(map._waterText(p, [2, 'km²']).popup, /২\.০০ বর্গকিমি/);
  map.language = 'en';
  assert.equal(map._waterText(p).tooltip, 'Chaktai Khal (চাক্তাই খাল) · canal');
  assert.match(map._waterText(p, [3.456, 'km']).popup, /3\.46 km/);
});
