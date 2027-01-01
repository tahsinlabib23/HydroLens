/**
 * Photographs the first moment of the opening river scene, for the stills in src/assets/river/still/ that stand in for
 * the scene while it is being prepared (src/components/hero/still.ts lays them exactly under it).
 *
 * Run it again whenever the scene's look, its camera or the opening month changes:
 *   npm run dev                                   (in another window)
 *   npm install --no-save playwright-core         (once; it uses the Chrome that is already on the computer)
 *   node tools/build_river_still.mjs <folder for the PNG files> [http://127.0.0.1:5173]
 * and save the PNG files as WebP (quality about 72) under the same names.
 */
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const [folder, site = 'http://127.0.0.1:5173'] = process.argv.slice(2);
/**
 * screen: the layout it is taken from. `horizon` and `front` are what RiverView hands to setView() there.
 * out: size of the picture; across/up: how far it reaches from the vanishing point, as tangents (to all four sides).
 */
const STILLS = JSON.parse(fs.readFileSync(new URL('./river_still.json', import.meta.url), 'utf8'));

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--force-color-profile=srgb'] });
fs.mkdirSync(folder, { recursive: true });
for (const [name, s] of Object.entries(STILLS)) {
  const page = await browser.newPage();
  await page.route('**/still-page', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  const change = (file, pairs) =>
    page.route(`**/hero/scene/${file}*`, async (route) => {
      const answer = await route.fetch();
      let text = await answer.text();
      for (const [from, to] of pairs) {
        if (text.split(from).length !== 2) throw new Error(`${file}: "${from}" is not there once`);
        text = text.replace(from, () => to);
      }
      await route.fulfill({ response: answer, body: text });
    });
  const [w, h] = s.screen;
  const fov = Math.min(54, Math.max(40, (2 * Math.atan(0.56 / (w / h)) * 180) / Math.PI)); // viewAngle() in still.ts
  const focal = h / 2 / Math.tan((fov * Math.PI) / 360);
  // the same camera, looking wider and with more dots
  await change('createRiver.ts', [
    ['renderer.setPixelRatio(scale);', 'renderer.setPixelRatio(1);'],
    ['renderer.setSize(width, height, false);', `renderer.setSize(${s.out[0]}, ${s.out[1]}, false);`],
    ['camera.setViewOffset(', `const real = camera.fov; camera.fov = ${(Math.atan(s.up) * 360) / Math.PI}; camera.aspect = ${s.across / s.up}; camera.clearViewOffset(); camera.updateProjectionMatrix(); camera.fov = real; void (`],
  ]);
  // the clouds hang lower behind the words: keep that where it is on the screen it is taken from
  const fx = (s.across * 2 * focal) / w;
  const fy = (s.up * 2 * focal) / h;
  await change('sky.ts', [['vec2 at=gl_FragCoord.xy/uScreen;', `vec2 at=(gl_FragCoord.xy/uScreen-.5)*vec2(${fx.toFixed(6)},${fy.toFixed(6)})+vec2(.5,${(1 - s.horizon).toFixed(6)});`]]);
  await page.goto(`${site}/still-page`);
  const data = await page.evaluate(
    async ({ s, w, h }) => {
      const { createRiver } = await import('/src/components/hero/scene/createRiver.ts');
      const { SEPTEMBER } = await import('/src/components/hero/scene/season.ts');
      const canvas = document.createElement('canvas');
      const river = await createRiver(canvas, { month: SEPTEMBER, still: false, signal: new AbortController().signal, onFirstPicture() {}, onLost() {} });
      river.setView(w, h, s.horizon, s.front);
      return canvas.toDataURL('image/png');
    },
    { s, w, h },
  );
  fs.writeFileSync(`${folder}/${name}.png`, Buffer.from(data.split(',')[1], 'base64'));
  console.log(name, s.out.join('x'));
  await page.close();
}
await browser.close();
