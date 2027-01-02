import type { Page, Route } from '@playwright/test';
import { expect, open, stage, test } from '../fixtures';

// Answers are replaced here on their way to the page. What these tests show is how the app behaves, not the server.

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => ({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
const anyTrouble = [/status of \d{3}/, /^server 5\d\d/, /ERR_FAILED|ERR_CONNECTION/];
/** Counts the questions, and answers them. */
async function answer(page: Page, url: RegExp, give: (route: Route, turn: number) => unknown) {
  const seen = { times: 0 };
  await page.route(url, (route) => give(route, (seen.times += 1)));
  return seen;
}
const WEATHER = /\/api\/v1\/weather\//;
const sky = (page: Page) => stage(page, 'hydrology').getByRole('region', { name: 'Rain and weather' });

test.describe('an answer that is no answer', () => {
  const CASES: Array<[what: string, give: (route: Route) => unknown, words: RegExp, asked: number]> = [
    ['500', (r) => r.fulfill({ status: 500, body: 'Internal Server Error' }), /server had a problem/, 1],
    ['502 of a proxy', (r) => r.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' }), /server had a problem/, 3],
    ['503', (r) => r.fulfill(json({ detail: 'busy' }, 503)), /Several satellite checks are running/, 1],
    ['503 of a host that restarts', (r) => r.fulfill({ status: 503, contentType: 'text/html', body: '<html>Service unavailable</html>' }), /server had a problem/, 1],
    ['429', (r) => r.fulfill(json({ detail: 'too_many' }, 429, { 'Retry-After': '60' })), /Too many requests/, 1],
    ['403', (r) => r.fulfill(json({ detail: 'role_too_low' }, 403)), /account cannot do this/, 1],
    ['a broken connection', (r) => r.abort('failed'), /Cannot reach the HydroLens server/, 3],
    ['half a JSON', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"hourly": {"time": ["20' }), /server had a problem/, 3],
    ['a login page of the Wi-Fi with status 200', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>Free Wi-Fi</html>' }), /server had a problem/, 3],
  ];
  for (const [what, give, words, asked] of CASES)
    test(`${what}: plain words, no code, and "Try again" works`, async ({ page, trouble }) => {
      trouble.expected.push(...anyTrouble);
      let broken = true;
      const seen = await answer(page, WEATHER, (route) => (broken ? give(route) : route.fallback()));
      await open(page, 'hydrology', 'sariakandi');
      await expect(sky(page).getByRole('alert')).toContainText(words, { timeout: 15_000 });
      await expect(sky(page)).not.toContainText(/undefined|NaN|\[object|Traceback|<html/);
      expect(seen.times).toBe(asked); // questions are repeated only when the answer did not come from the server, or not whole
      broken = false;
      await sky(page).getByRole('button', { name: 'Try again' }).click();
      await expect(sky(page).getByText('Rain in the next 24 hours')).toBeVisible();
    });

  test('503 with a reason: this server was set up without the weather, so there is nothing to try again', async ({ page, trouble }) => {
    trouble.expected.push(...anyTrouble);
    await answer(page, WEATHER, (route) => route.fulfill(json({ detail: 'The weather service is not configured.' }, 503)));
    await open(page, 'hydrology', 'sariakandi');
    await expect(sky(page)).toContainText('Not available on this server.');
  });

  const SHAPES: Array<[string, unknown]> = [['null', null], ['an empty object', {}], ['a list', []], ['numbers as words', { hourly: { time: 'soon', precipitation: 'much' }, current: 'warm' }]];
  for (const [what, body] of SHAPES)
    test(`${what} instead of the weather does not take the page down`, async ({ page, trouble }) => {
      trouble.expected.push(/^console: /);
      await answer(page, WEATHER, (route) => route.fulfill(json(body)));
      await open(page, 'hydrology', 'sariakandi');
      await expect(stage(page, 'hydrology').getByRole('heading', { level: 1 })).toBeVisible();
      await expect(stage(page, 'hydrology').getByRole('region', { name: 'The ground' })).toBeVisible();
      await expect(stage(page, 'hydrology')).not.toContainText(/undefined|NaN/);
    });
});

test('the whole server away: every screen stands, says so, and recovers by itself', async ({ page, trouble }) => {
  trouble.expected.push(...anyTrouble);
  let away = true;
  await page.route('**/api/**', (route) => (away ? route.abort('connectionrefused') : route.fallback()));
  for (const name of ['map', 'area', 'review', 'community', 'ops'] as const) {
    await page.goto(`/#/${name}`);
    await expect(stage(page, name)).toHaveClass(/is-on/);
    await expect(page.getByText('No connection to the HydroLens server.').first()).toBeVisible();
  }
  away = false;
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(page.getByText('No connection to the HydroLens server.')).toHaveCount(0);
  await page.goto('/#/map/sariakandi');
  await expect(stage(page, 'map').getByText('742.7').first()).toBeVisible();
});

test('a list of checks that cannot be read is an error, never "no check yet"', async ({ page, trouble }) => {
  trouble.expected.push(...anyTrouble);
  await answer(page, /\/api\/v1\/analyses\?region_id/, (route) => route.fulfill(json({ detail: 'x' }, 404)));
  await open(page, 'review', 'sariakandi');
  await expect(page.locator('#review-open').getByRole('alert')).toBeVisible();
  await expect(page.getByText('Nobody has compared pictures of this place yet.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  await expect(page.getByText('No satellite check here yet')).toHaveCount(0);
});

test.describe('a field report', () => {
  const write = async (page: Page) => {
    await open(page, 'map', 'sariakandi');
    await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Report' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: /Say what happened/ }).click();
    await sheet.locator('label').filter({ has: page.getByRole('radio', { name: 'The bank is breaking' }) }).click();
    await sheet.getByLabel(/One line about it/).fill('20 metres fell');
    await sheet.getByRole('button', { name: 'Send report' }).click();
    return sheet;
  };
  const SEND = /\/api\/v1\/observations(\?|$)/;
  for (const [status, detail, words] of [[400, 'bad', /./], [413, 'too big', /./], [422, [{ msg: 'x' }], /Check the date and the text/], [429, 'too_many', /Too many requests/], [500, '', /server had a problem/]] as const)
    test(`refused with ${status}: nothing says it was sent, the text stays, and it is sent once`, async ({ page, trouble }) => {
      trouble.expected.push(...anyTrouble);
      let sent = 0;
      await page.route(SEND, (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        sent += 1;
        return route.fulfill(json({ detail }, status));
      });
      const sheet = await write(page);
      await expect(sheet.getByRole('alert').first()).toContainText(words);
      await expect(page.getByText('Sent. Thank you')).toHaveCount(0);
      await expect(sheet.getByLabel(/One line about it/)).toHaveValue('20 metres fell');
      expect(sent).toBe(1);
    });
});

test.describe('a check on the server', () => {
  const start = async (page: Page) => {
    await open(page, 'review', 'teesta_dalia');
    await page.getByRole('button', { name: 'Start the check' }).click();
  };
  const QUEUED = json({ job_id: 'job-1', analysis_id: 'a-1', state: 'queued', status_url: '/api/v1/jobs/job-1' }, 202);

  test('that fails says so in plain words and can be started again', async ({ page }) => {
    await page.route('**/api/v1/analyses/auto-fusion', (route) => route.fulfill(QUEUED));
    await page.route('**/api/v1/jobs/job-1', (route) => route.fulfill(json({ id: 'job-1', state: 'failed', progress: 40, message: 'x', error: 'RuntimeError: could not find two usable Sentinel scenes' })));
    await start(page);
    await expect(page.getByText(/The check of Teesta.* did not work/)).toBeVisible();
    await expect(page.locator('#review-new')).not.toContainText('RuntimeError');
    await expect(page.getByRole('button', { name: 'Start the check' })).toBeEnabled();
  });

  test('goes on through a short break of the connection, and is started only once', async ({ page, trouble }) => {
    trouble.expected.push(...anyTrouble);
    const begun = await answer(page, /auto-fusion/, (route) => route.fulfill(QUEUED));
    await answer(page, /\/jobs\/job-1/, (route, turn) => {
      if (turn === 2) return route.abort('failed');
      if (turn === 3) return route.fulfill({ status: 503, body: '' });
      return route.fulfill(json({ id: 'job-1', state: 'running', progress: Math.min(90, turn * 10), message: 'Reading pictures' }));
    });
    await start(page);
    await expect(page.getByRole('progressbar').first()).toHaveAttribute('aria-valuenow', /[4-9]0/, { timeout: 40_000 });
    await expect(page.getByText(/did not work/)).toHaveCount(0);
    expect(begun.times).toBe(1);
  });

  test('is found again after a reload', async ({ page }) => {
    await page.route('**/api/v1/analyses/auto-fusion', (route) => route.fulfill(QUEUED));
    await page.route('**/api/v1/jobs/job-1', (route) => route.fulfill(json({ id: 'job-1', state: 'running', progress: 30, message: 'Reading pictures' })));
    await start(page);
    await expect(page.getByText(/^Checking Teesta/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/^Checking Teesta/)).toBeVisible();
  });
});

test('a login that ends in the middle keeps the written case', async ({ page, trouble }) => {
  trouble.expected.push(...anyTrouble);
  const user = { id: 1, username: 'x', name: 'Test Person', role: 'upazila_reviewer', agency: 'BWDB', must_change_password: false };
  let inside = true;
  await page.route('**/api/v1/auth/me', (route) => route.fulfill(json({ user: inside ? user : null })));
  await page.route(/\/api\/v1\/ops\//, (route) => (inside ? (route.request().method() === 'GET' ? route.fulfill(json(route.request().url().includes('overview') ? {} : [])) : route.fulfill(json({ detail: 'login_required' }, 401))) : route.fulfill(json({ detail: 'login_required' }, 401))));
  await open(page, 'ops');
  await page.getByRole('button', { name: 'Open a new case' }).click();
  await page.getByRole('button', { name: 'Other', exact: true }).click();
  await page.getByLabel('Case title').fill('Half written case');
  inside = false;
  await page.getByRole('button', { name: 'Open the case' }).click();
  await expect(page.getByText('Your login has ended.')).toBeVisible();
  inside = true;
  await page.route('**/api/v1/auth/login', (route) => route.fulfill(json({ user })));
  await page.getByLabel('Login name').fill('x');
  await page.getByLabel('Password', { exact: true }).fill('a-password-here');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByLabel('Case title')).toHaveValue('Half written case');
});

test.describe('without WebGL', () => {
  test('the opening screen and the globe still lead to the map', async ({ page, trouble }) => {
    trouble.expected.push(/WebGL/i);
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return /webgl/.test(kind) ? null : (real as any).call(this, kind, ...rest);
      } as typeof real;
    });
    await open(page, 'hero');
    await expect(page.getByRole('heading', { name: 'See the river change.' })).toBeVisible();
    await open(page, 'globe');
    await stage(page, 'globe').getByRole('button', { name: /^Sariakandi/ }).click();
    await expect(page).toHaveURL(/#\/map\/sariakandi/);
    await expect(stage(page, 'map').getByText('742.7').first()).toBeVisible();
  });

  test('a graphics card that is lost while the scene runs leaves the page usable', async ({ page, trouble }) => {
    trouble.expected.push(/WebGL|context/i);
    await open(page, 'hero');
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#stage-hero canvas');
      const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    });
    await page.getByRole('button', { name: 'See the map' }).click();
    await expect(stage(page, 'map')).toHaveClass(/is-on/);
  });
});

test('files of an old version that are gone: the screen offers to load the page again', async ({ page, trouble }) => {
  trouble.expected.push(/./);
  await open(page, 'hero');
  await page.route(/\/assets\/HydrologyStage-.*\.js/, (route) => route.fulfill({ status: 404, body: '' }));
  await page.evaluate(() => (location.hash = '#/hydrology/sariakandi'));
  await expect(stage(page, 'hydrology').getByRole('button')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible();
  await page.unroute(/\/assets\/HydrologyStage-.*\.js/);
  await stage(page, 'hydrology').getByRole('button').first().click();
  await expect(stage(page, 'hydrology').getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 });
});

test('a very large and partly broken map layer neither freezes nor breaks the map', async ({ page }) => {
  const ring = (x: number, y: number) => [[[x, y], [x + 0.004, y], [x + 0.004, y + 0.003], [x, y + 0.003], [x, y]]];
  const features = Array.from({ length: 12_000 }, (_, i) => ({
    type: 'Feature',
    properties: { class: i % 2 ? 'possible_water_to_land_change' : 'possible_new_water_extent', feature_role: 'candidate_parent', area_m2: 5000 + i },
    geometry: i % 500 === 0 ? null : i % 501 === 0 ? { type: 'Polygon', coordinates: [] } : { type: 'Polygon', coordinates: ring(89.5 + (i % 120) * 0.0016, 24.78 + Math.floor(i / 120) * 0.0016) },
  }));
  const seen = await answer(page, /\/analyses\/[^/]+\/geojson/, (route) => route.fulfill(json({ type: 'FeatureCollection', features })));
  await open(page, 'map', 'sariakandi');
  await expect(stage(page, 'map').getByText('742.7').first()).toBeVisible();
  await page.waitForTimeout(1500);
  const waited = await page.evaluate(async () => {
    let worst = 0;
    let last = performance.now();
    for (let i = 0; i < 40; i++) {
      document.querySelector<HTMLElement>('#stage-map [role=application]')!.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 ? 'ArrowLeft' : 'ArrowRight', bubbles: true }));
      await new Promise(requestAnimationFrame);
      worst = Math.max(worst, performance.now() - last);
      last = performance.now();
    }
    return worst;
  });
  expect(waited).toBeLessThan(1500);
  expect(seen.times).toBeGreaterThan(0);
  // of the 6,000 that became land 12 have no usable outline; they did not take the others along
  await open(page, 'review', 'sariakandi');
  await expect(page.locator('#review-spots').getByText(/of 5,?988 spots/)).toBeVisible();
});

test('going round all screens many times does not pile up memory, canvases or questions', async ({ page }) => {
  test.setTimeout(150_000);
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  const heap = async () => {
    await client.send('HeapProfiler.collectGarbage');
    return (await client.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')!.value / 1e6;
  };
  const round = async () => {
    for (const to of ['', 'globe', 'map/sariakandi', 'area', 'compare/sariakandi', 'review/sariakandi', 'hydrology/sariakandi', 'community/sariakandi', 'ops']) {
      await page.evaluate((hash) => (location.hash = `#/${hash}`), to);
      await page.waitForTimeout(1300);
    }
  };
  await page.goto('/');
  await round();
  await round();
  const early = await heap();
  for (let i = 0; i < 4; i++) await round();
  const late = await heap();
  console.log(`memory after 2 rounds ${early.toFixed(0)} MB, after 6 rounds ${late.toFixed(0)} MB`);
  expect(late - early).toBeLessThan(40);
  expect(await page.locator('canvas').count()).toBeLessThan(25);
  // standing still, the page asks only for what it has to keep fresh
  let asked = 0;
  page.on('request', (r) => r.url().includes('/api/') && (asked += 1));
  await page.waitForTimeout(15_000);
  expect(asked).toBeLessThan(6);
});

test('what had the focus in a window is replaced by an answer: the focus stays in the window', async ({ page }) => {
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  await answer(page, /\/api\/v1\/analyses\/[^/?]+$/, async (route) => {
    await held;
    return route.fallback();
  });
  await open(page, 'map', 'sariakandi');
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Reports' });
  const list = dialog.getByRole('combobox').first();
  await list.focus();
  await expect(dialog.getByText('Loading the satellite check…')).toBeVisible();
  go();
  await expect(dialog.getByText('Loading the satellite check…')).toHaveCount(0);
  await expect(dialog.getByText('742.7').first()).toBeVisible();
  await page.waitForTimeout(200);
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
});
