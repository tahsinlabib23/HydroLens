import type { Locator, Page } from '@playwright/test';
import { accessibilityFaults, expect, logIn, open, pastTheEdge, stage, test } from '../fixtures';

/** What opens over a screen, or only after a press, is not seen by the checks of the screens themselves. */
const tools = (name: string | RegExp) => async (page: Page) => {
  await page.getByRole('button', { name: 'More tools' }).click();
  await page.getByRole('dialog').getByRole('button', { name }).click();
};
const WINDOWS: Array<[name: string, show: (page: Page) => Promise<unknown>]> = [
  ['More tools', (page) => page.getByRole('button', { name: 'More tools' }).click()],
  ['Reports', (page) => page.getByRole('button', { name: 'Reports', exact: true }).click()],
  ['How to read the map', tools('How to read the map')],
  ['One-page summary', tools('One-page summary to print')],
  ['Assistant', tools('Ask the assistant')],
  ['Open data', tools('Open data')],
  ['Privacy', tools('Privacy')],
  ['Tour', tools('Take the tour')],
  ['Report', (page) => page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Report' }).click()],
];

test.describe('windows over the map: no fault that axe can find, nothing cut off', () => {
  for (const [size, width, height] of [['wide', 1280, 800], ['phone', 390, 844]] as const)
    for (const [name, show] of WINDOWS)
      test(`${name}, ${size}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await open(page, 'map', 'sariakandi');
        await show(page);
        await page.waitForTimeout(900);
        expect(await accessibilityFaults(page)).toEqual([]);
        expect(await pastTheEdge(page)).toEqual([]);
      });
});

test('the desk after the login: every part, wide and on a phone', async ({ page }) => {
  test.setTimeout(150_000);
  await logIn(page, 'admin');
  const faults: string[] = [];
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    const tabs = stage(page, 'ops').getByRole('tab');
    await expect(tabs.first()).toBeVisible();
    for (const tab of await tabs.all()) {
      await tab.click();
      await page.waitForTimeout(900);
      const where = `${width} ${await tab.innerText()}`;
      faults.push(...(await accessibilityFaults(page)).map((f) => `${where}: ${f}`), ...(await pastTheEdge(page)).map((f) => `${where}: ${f}`));
    }
  }
  expect(faults).toEqual([]);
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  /** A real touch, as the browser gets it from a screen: unlike a mouse it can be taken over for scrolling. */
  async function swipe(page: Page, on: Locator, from: [number, number], to: [number, number]) {
    const box = (await on.boundingBox())!;
    const client = await page.context().newCDPSession(page);
    const at = (t: number) => [{ x: box.x + box.width * (from[0] + (to[0] - from[0]) * t), y: box.y + box.height * (from[1] + (to[1] - from[1]) * t) }];
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let i = 1; i <= 10; i++) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 10) });
      await page.waitForTimeout(16);
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  test('the line between the two pictures follows the finger', async ({ page }) => {
    await open(page, 'compare', 'sariakandi');
    const line = page.getByRole('slider', { name: 'Line between the two pictures' });
    await expect(line).toBeVisible();
    const before = Number(await line.getAttribute('aria-valuenow'));
    const box = (await line.boundingBox())!;
    await swipe(page, line, [0.5, 0.5], [0.5 + 110 / box.width, 0.5]);
    await expect.poll(async () => Number(await line.getAttribute('aria-valuenow'))).toBeGreaterThan(before + 10);
  });

  test('the map follows the finger, and the page does not', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    const map = page.locator('#stage-map .leaflet-container');
    await page.waitForTimeout(2500);
    const where = () => page.locator('#stage-map .leaflet-map-pane').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
    const before = await where();
    await swipe(page, map, [0.7, 0.45], [0.3, 0.45]);
    await expect.poll(async () => Math.abs((await where()) - before)).toBeGreaterThan(60);
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
  });

  test('a picture that is too large is refused, and the report can still be sent', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Report' }).tap();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: /Say what happened/ }).tap();
    await sheet.locator('label').filter({ has: page.getByRole('radio', { name: 'The bank is breaking' }) }).tap();
    await sheet.getByRole('button', { name: /Add a photo/ }).tap();
    await sheet.getByLabel('Choose a photo').setInputFiles({ name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(45_000_000, 7) });
    await expect(sheet.getByRole('alert').first()).toBeVisible();
    await sheet.getByRole('button', { name: 'Send report' }).tap();
    await expect(page.getByRole('dialog', { name: 'Sent. Thank you' })).toBeVisible();
  });
});

test.describe('in Bangla', () => {
  test.use({ lang: 'bn' });
  test('the desk and the windows leave no English sentence', async ({ page }) => {
    test.setTimeout(120_000);
    const english = () =>
      page.evaluate(() => {
        const out: string[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const text = walk.currentNode.textContent!.trim();
          const el = walk.currentNode.parentElement!;
          if (!el.checkVisibility() || el.closest('[lang="en"], [translate="no"], script, style, noscript, option')) continue;
          if (/Sand where the channel was|Went there, new char|Two at once|from a colleague/.test(text)) continue; // typed by the people of the other tests
          if (/(?:\b[a-z]{2,}\b[ ,]+){2}\b[a-z]{2,}\b/.test(text)) out.push(text.slice(0, 80));
        }
        return out;
      });
    await open(page, 'map', 'sariakandi');
    const found: string[] = [];
    await page.locator('header').getByRole('button').last().click();
    await page.waitForTimeout(900);
    found.push(...(await english()));
    await page.keyboard.press('Escape');
    await page.goto('/#/ops');
    await page.locator('#stage-ops input[autocomplete=username]').fill('agency-admin');
    await page.locator('#stage-ops input[type=password]').fill(process.env.E2E_PASSWORD!);
    await page.keyboard.press('Enter');
    const tabs = stage(page, 'ops').getByRole('tab');
    await expect(tabs.first()).toBeVisible();
    for (const tab of await tabs.all()) {
      await tab.click();
      await page.waitForTimeout(900);
      found.push(...(await english()).map((text) => `desk: ${text}`));
    }
    expect(found).toEqual([]);
  });
});
