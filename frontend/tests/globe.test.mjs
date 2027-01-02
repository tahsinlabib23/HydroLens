import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { globePlaces, numberWord } from '../src/components/globe/globePlaces.ts';
import { readRivers, RIBBON_FLOATS, riverRibbon } from '../src/components/globe/scene/rivers.ts';
import { between, direction, dot, eyeOf, homeView, mapView, toScreen } from '../src/components/globe/scene/view.ts';

const see = (view, w, h, lat, lon) => toScreen(view, eyeOf(view), w, h, direction(lat, lon));

test('Bangladesh rests between the words and the buttons, with the north at the top', () => {
  for (const [w, h, top, bottom] of [[1440, 900, 240, 660], [1024, 768, 200, 540], [390, 844, 290, 600], [360, 800, 290, 560]]) {
    const view = homeView(w, h, top, bottom);
    for (const [lat, lon] of [[26.6, 88.4], [20.75, 92.3], [22.0, 89.0], [25.0, 92.4]]) {
      const at = see(view, w, h, lat, lon);
      assert.ok(at.x > 0 && at.x < w, `${lat} ${lon} is at x ${at.x} of ${w}`);
      assert.ok(at.y > top && at.y < bottom + 8, `${lat} ${lon} is at y ${at.y}, free from ${top} to ${bottom}`);
      assert.ok(at.facing > 0);
    }
    assert.ok(see(view, w, h, 26, 90).y < see(view, w, h, 22, 90).y);
    assert.ok(see(view, w, h, 24, 88).x < see(view, w, h, 24, 92).x);
    assert.ok(see(view, w, h, -30, -90).facing < 0, 'the other side of the earth is hidden');
  }
});

test('a flight ends straight above the place, as wide as the map shows it', () => {
  const home = homeView(1440, 900, 240, 660);
  const to = mapView(home, 24.86, 89.6, 12);
  const end = between(home, to, 1);
  const middle = see(end, 1440, 900, 24.86, 89.6);
  assert.ok(Math.hypot(middle.x - 720, middle.y - 450) < 0.01);
  // one 256-pixel tile of level 12 is 360 / 4096 degrees wide
  const tile = see(end, 1440, 900, 24.86, 89.6 + 360 / 4096);
  assert.ok(Math.abs(tile.x - 720 - 256) < 2, `${tile.x - 720} pixels for one tile`);
});

test('the place stays on the screen during the whole flight', () => {
  const home = homeView(1440, 900, 240, 660);
  for (const [lat, lon] of [[26.05, 89.11], [22.35, 91.83]]) {
    for (let t = 0; t <= 1; t += 0.05) {
      const at = see(between(home, mapView(home, lat, lon, 14), t), 1440, 900, lat, lon);
      assert.ok(at.x > 200 && at.x < 1240 && at.y > 100 && at.y < 800, `${t}: ${at.x}, ${at.y}`);
    }
  }
});

test('the light on the rivers runs to the sea, and meets where rivers meet', () => {
  const stored = JSON.parse(readFileSync(new URL('../src/assets/globe/rivers.json', import.meta.url), 'utf8'));
  const rivers = readRivers(stored);
  assert.deepEqual(rivers.slice(0, 4).map((r) => r.id), ['brahmaputra', 'ganges', 'meghna', 'teesta']);
  for (const [i, river] of rivers.entries()) {
    for (let k = 1; k < river.toSea.length; k++) assert.ok(river.toSea[k] < river.toSea[k - 1], river.id);
    const joins = stored[i].joins;
    if (!joins) assert.equal(river.toSea.at(-1), 0);
    else {
      const main = rivers.find((r) => r.id === joins[0]);
      assert.ok(Math.abs(river.toSea.at(-1) - main.toSea[joins[1]]) < 1e-6);
      assert.ok(dot(river.points.at(-1), main.points[joins[1]]) > 0.9999999);
    }
  }
  const brahmaputra = rivers[0].fromSource.at(-1);
  assert.ok(brahmaputra > 2300 && brahmaputra < 3300, `${brahmaputra} km from the source to the sea`);
  assert.equal(riverRibbon(rivers).length % RIBBON_FLOATS, 0);
});

const region = (id, label, module, center = [24, 90], more = {}) => ({ region: { id, label, module, center, district: 'Dhaka', ...more }, label });

test('places of the open module come first, with the number of their saved checks', () => {
  const options = [region('a', 'Arial Beel · sample', 'canalwatch'), region('k', 'Kazipur · Jamuna', 'charlife'), region('s', 'Sariakandi · Jamuna', 'charlife')];
  const places = globePlaces(options, 'charlife', [{ region_id: 's' }, { region_id: 's' }, { region_id: 'a' }]);
  assert.deepEqual(places.map((p) => [p.id, p.open, p.checks]), [['k', true, 0], ['s', true, 2], ['a', false, 1]]);
  assert.deepEqual(globePlaces(options, 'canalwatch', null).map((p) => [p.id, p.checks]), [['a', null], ['k', null], ['s', null]]);
});

test('two places on one river can be told apart, also when one of them has no Bangla name', () => {
  const options = [
    region('h', 'গঙ্গা · হার্ডিঞ্জ ব্রিজ', 'charlife', [24, 89], { label_en: 'Ganges · Hardinge Bridge' }),
    region('p', 'Ganges · Pabna / Kushtia', 'charlife', [23.9, 89.3], { label_en: 'Ganges · Pabna / Kushtia' }),
    region('t', 'তিস্তা · ডালিয়া', 'charlife', [26, 89], { label_en: 'Teesta · Dalia' }),
  ];
  assert.deepEqual(globePlaces(options, 'charlife', []).map((p) => p.needsDetail), [true, true, false]);
});

test('a place without coordinates is left out instead of breaking the globe', () => {
  assert.equal(globePlaces([region('x', 'X', 'charlife', null)], 'charlife', []).length, 0);
});

test('numbers in the headline are words up to twelve', () => {
  assert.deepEqual([1, 11, 12, 13].map(numberWord), ['One', 'Eleven', 'Twelve', '13']);
});

test('when the server gives as many checks as it can, a place without one among them is "not known", not "none"', () => {
  const options = [{ region: { id: 'a', label: 'A', module: 'charlife', center: [24, 89] }, label: 'A' }, { region: { id: 'b', label: 'B', module: 'charlife', center: [24, 90] }, label: 'B' }];
  const checks = (n) => Array.from({ length: n }, () => ({ region_id: 'a' }));
  assert.deepEqual(globePlaces(options, 'charlife', checks(3)).map((p) => [p.checks, p.more]), [[3, false], [0, false]]);
  assert.deepEqual(globePlaces(options, 'charlife', checks(200)).map((p) => [p.checks, p.more]), [[200, true], [null, true]]);
});
