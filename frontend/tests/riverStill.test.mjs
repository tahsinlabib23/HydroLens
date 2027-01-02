// The still of the river must lie exactly under the live scene, also before the app has arrived.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { layStill, stillFor } from '../src/components/hero/still.ts';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const early = read('public/assets/opening-still.js');

function openPage(width, height, lang = 'en', hash = '#/') {
  const img = { style: {} };
  const seen = { removed: false };
  const box = { querySelector: () => img, style: { setProperty() {} }, remove: () => (seen.removed = true) };
  vm.runInNewContext(early, {
    window: { innerWidth: width, innerHeight: height, addEventListener() {} },
    location: { hash },
    localStorage: { getItem: () => lang },
    document: { getElementById: () => box },
  });
  const laid = Object.fromEntries([...(img.style.cssText ?? '').matchAll(/(\w+):(-?[\d.]+)px/g)].map((m) => [m[1], Number(m[2])]));
  return { ...seen, laid };
}

// language, screen, and where the browser really puts the horizon (52 % down the button), in pixels
const MEASURED = [
  ['en', 1440, 900, 421],
  ['en', 1920, 1080, 512],
  ['en', 2560, 1440, 692],
  ['en', 1280, 800, 348],
  ['en', 1280, 720, 308],
  ['en', 1366, 768, 351],
  ['en', 1024, 768, 320],
  ['en', 900, 600, 232],
  ['en', 768, 1024, 440],
  ['en', 600, 900, 476],
  ['en', 390, 844, 488],
  ['en', 412, 915, 514],
  ['en', 430, 932, 525],
  ['en', 360, 800, 463],
  ['en', 375, 667, 398],
  ['en', 320, 568, 344],
  ['en', 844, 390, 226],
  ['bn', 1440, 900, 435],
  ['bn', 1920, 1080, 525],
  ['bn', 2560, 1440, 705],
  ['bn', 1280, 800, 360],
  ['bn', 1280, 720, 320],
  ['bn', 1366, 768, 349],
  ['bn', 1024, 768, 330],
  ['bn', 900, 600, 241],
  ['bn', 768, 1024, 447],
  ['bn', 600, 900, 483],
  ['bn', 390, 844, 472],
  ['bn', 412, 915, 497],
  ['bn', 430, 932, 507],
  ['bn', 360, 800, 448],
  ['bn', 375, 667, 382],
  ['bn', 320, 568, 330],
  ['bn', 844, 390, 231],
];

test('before the app arrives the still already lies where the app will put it', () => {
  for (const [lang, width, height, line] of MEASURED) {
    const { laid } = openPage(width, height, lang);
    const real = layStill(width, height, line / height);
    for (const side of ['width', 'height', 'left']) assert.ok(Math.abs(laid[side] - real[side]) < 0.01, `${lang} ${width}x${height} ${side}`);
    assert.ok(Math.abs(laid.top - real.top) <= 6, `${lang} ${width}x${height}: ${laid.top - real.top} px too low`);
  }
});

test('the still covers every usual screen', () => {
  for (const [, width, height, line] of [...MEASURED, ['en', 3440, 1440, 690]]) {
    const { left, top, width: w, height: h } = layStill(width, height, line / height);
    assert.ok(left <= 0 && top <= 0 && left + w >= width && top + h >= height, `${width}x${height}`);
  }
});

test('only the opening screen shows it', () => {
  for (const hash of ['', '#/', '#', '#/mapping']) assert.equal(openPage(1440, 900, 'en', hash).removed, false, hash);
  for (const hash of ['#/map', '#/map/sariakandi', '#/globe', '#/ops/teesta_dalia', '#/area', '#/area/5.1']) assert.equal(openPage(1440, 900, 'en', hash).removed, true, hash);
});

test('the page chooses the picture by the same limits', () => {
  assert.deepEqual([[390, 844], [620, 1000], [768, 1024], [1100, 1000], [1440, 900]].map(([w, h]) => stillFor(w, h).name), ['phone', 'phone', 'tablet', 'tablet', 'wide']);
  for (const file of ['index.html', 'src/components/hero/RiverView.tsx']) {
    assert.match(read(file), /max-aspect-ratio: 62\/100\)"[^>]*phone/i, file);
    assert.match(read(file), /max-aspect-ratio: 110\/100\)"[^>]*tablet/i, file);
  }
});
