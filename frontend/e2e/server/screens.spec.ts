import { accessibilityFaults, expect, open, pastTheEdge, PILOTS, STAGES, stage, test, type Stage } from '../fixtures';

const ABOUT_A_PLACE: Stage[] = ['map', 'compare', 'review', 'hydrology', 'community', 'ops'];
const placeOf = (name: Stage) => (ABOUT_A_PLACE.includes(name) ? 'sariakandi' : undefined);

test.describe('every screen', () => {
  for (const name of STAGES)
    test(`${name} opens by its address and again after a reload`, async ({ page }) => {
      await open(page, name, placeOf(name));
      await expect(stage(page, name).getByRole(name === 'map' || name === 'compare' ? 'application' : 'heading').first()).toBeVisible();
      await expect(page).toHaveTitle(/HydroLens/);
      await page.reload();
      await expect(stage(page, name)).toHaveClass(/is-on/);
      await expect(page).toHaveURL(new RegExp(`#/${name === 'hero' ? '$' : name}`));
      await expect(page.locator('.stage.is-on')).toHaveCount(1);
    });

  test('the opening screen is never black: a picture of the river stands before the 3D scene', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'See the river change.' })).toBeVisible();
    await expect(stage(page, 'hero').locator('canvas').first()).toBeVisible();
    const bright = async () => {
      const shot = (await page.screenshot({ clip: { x: 700, y: 250, width: 400, height: 300 } })).toString('base64');
      return page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 });
        const pen = canvas.getContext('2d')!;
        pen.drawImage(image, 0, 0, 40, 30);
        const dots = pen.getImageData(0, 0, 40, 30).data;
        return dots.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / (40 * 30 * 3);
      }, shot);
    };
    await expect.poll(bright).toBeGreaterThan(25);
  });
});

test.describe('the address', () => {
  test('back and forward go through the screens that were opened', async ({ page }) => {
    await open(page, 'hero');
    const dock = page.getByRole('navigation', { name: 'Screens' });
    await dock.getByRole('button', { name: 'Pilots' }).click();
    await expect(page).toHaveURL(/#\/globe$/);
    await dock.getByRole('button', { name: 'Map', exact: true }).click();
    await expect(page).toHaveURL(/#\/map/);
    await page.goBack();
    await expect(stage(page, 'globe')).toHaveClass(/is-on/);
    await page.goForward();
    await expect(stage(page, 'map')).toHaveClass(/is-on/);
  });

  for (const address of ['#/nowhere', '#/map/%E0%A4%A', '#//', '#/area/<script>', '#/review/../../etc'])
    test(`a damaged address still opens a screen: ${address}`, async ({ page }) => {
      await page.goto(`/${address}`);
      await expect(page.locator('.stage.is-on')).toHaveCount(1);
      await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
    });

  test('an unknown place is named as unknown and the map still works', async ({ page, trouble }) => {
    trouble.expected.push(/404 .*regions\/no_such_place/);
    await page.goto('/#/map/no_such_place');
    await expect(page.getByText(/place in (this|the) (address|link)|does not exist|not found|no longer/i).first()).toBeVisible();
    await expect(stage(page, 'map').getByRole('application')).toBeVisible();
  });

  test('Back closes an open window and stays on the screen', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    await page.getByRole('button', { name: 'Reports', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Reports' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/#\/map\/sariakandi$/);
  });
});

test.describe('the five pilots', () => {
  test('each opens from the globe and shows its own name', async ({ page }) => {
    for (const [id, name] of Object.entries(PILOTS)) {
      await open(page, 'globe');
      await stage(page, 'globe').getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await expect(page).toHaveURL(new RegExp(`#/map/${id}$`));
      await expect(stage(page, 'map').getByRole('heading', { level: 2, name: new RegExp(name) })).toBeVisible();
    }
  });

  test('switching fast ends on the last place, with its own numbers', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    await page.route('**/api/v1/analyses?*', async (route) => {
      // the answers come back in the wrong order
      if (route.request().url().includes('sariakandi')) await new Promise((go) => setTimeout(go, 1500));
      await route.continue();
    });
    for (const place of ['kazipur', 'sariakandi', 'chaktai', 'sariakandi', 'kazipur']) {
      await page.evaluate((p) => (location.hash = `#/map/${p}`), place);
      await page.waitForTimeout(60);
    }
    await expect(stage(page, 'map').getByRole('heading', { level: 2, name: /Kazipur/ })).toBeVisible();
    await page.waitForTimeout(2200);
    await expect(stage(page, 'map').getByRole('heading', { level: 2, name: /Kazipur/ })).toBeVisible();
    await expect(stage(page, 'map').getByText('742.7')).toHaveCount(0); // that is Sariakandi's
  });
});

const SIZES = [[1920, 1080], [1440, 900], [1280, 800], [1024, 768], [768, 1024], [430, 932], [390, 844], [360, 800]] as const;

for (const lang of ['en', 'bn'] as const)
  test.describe(`on every size, in ${lang === 'en' ? 'English' : 'Bangla'}`, () => {
    test.use({ lang });
    for (const name of STAGES)
      test(`${name} keeps everything inside the window`, async ({ page }) => {
        await open(page, name, placeOf(name));
        const faults: string[] = [];
        for (const [width, height] of SIZES) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(350);
          faults.push(...(await pastTheEdge(page)).map((line) => `${width}x${height} ${line}`));
        }
        expect(faults).toEqual([]);
      });
  });

test.describe('Bangla', () => {
  test.use({ lang: 'bn' });
  for (const name of STAGES)
    test(`${name} leaves no English sentence`, async ({ page }) => {
      await open(page, name, placeOf(name));
      await page.waitForTimeout(1500);
      await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
      const english = await page.evaluate(() => {
        const out: string[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const text = walk.currentNode.textContent!.trim();
          const el = walk.currentNode.parentElement!;
          if (!el.checkVisibility() || el.closest('[lang="en"], [translate="no"], script, style, noscript, option')) continue;
          // names of satellites, file formats and agencies stay as they are; three plain words in a row are a sentence
          if (/(?:\b[a-z]{2,}\b[ ,]+){2}\b[a-z]{2,}\b/.test(text)) out.push(text.slice(0, 80));
        }
        return out;
      });
      expect(english).toEqual([]);
    });

  test('the language is kept after a reload and changes back with one press', async ({ page }) => {
    await open(page, 'area');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'আমার এলাকা' })).toBeVisible();
    await page.getByRole('button', { name: 'Show in English' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Find my area' })).toBeVisible();
  });
});

test('the opening screen and the review do not jump while they load', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).jumps = 0;
    new PerformanceObserver((list) => list.getEntries().forEach((e: any) => !e.hadRecentInput && ((window as any).jumps += e.value))).observe({ type: 'layout-shift', buffered: true });
  });
  for (const name of ['hero', 'review'] as const) {
    await open(page, name, placeOf(name));
    await page.reload(); // a fresh start on this very screen
    await page.waitForTimeout(4500);
    expect(await page.evaluate(() => (window as any).jumps), name).toBeLessThan(0.1); // what Google calls good
  }
});

test.describe('accessibility', () => {
  for (const name of STAGES)
    test(`${name} has no fault that axe can find, wide and on a phone`, async ({ page }) => {
      await open(page, name, placeOf(name));
      await page.waitForTimeout(1200);
      const wide = await accessibilityFaults(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(600);
      expect([...wide.map((l) => `wide ${l}`), ...(await accessibilityFaults(page)).map((l) => `phone ${l}`)]).toEqual([]);
    });

  test('a window takes the focus, keeps it, and gives it back with Escape', async ({ page }) => {
    await open(page, 'map', 'sariakandi');
    const opener = page.getByRole('button', { name: 'Reports', exact: true });
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Reports' });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('the first Tab offers to skip to the main content', async ({ page }) => {
    await open(page, 'area');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('with reduced motion the opening scene stands still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 'hero');
    await page.waitForTimeout(2500);
    const clip = { x: 640, y: 200, width: 500, height: 350 };
    const first = await page.screenshot({ clip });
    await page.waitForTimeout(1200);
    expect((await page.screenshot({ clip })).equals(first)).toBe(true);
  });
});
