import { expect, test as base, type Page } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

export { expect };
export const STAGES = ['hero', 'globe', 'map', 'area', 'compare', 'review', 'hydrology', 'community', 'ops'] as const;
export type Stage = (typeof STAGES)[number];
export const PILOTS = { sariakandi: 'Sariakandi', kazipur: 'Kazipur', ramchandrapur: 'Ramchandrapur', chaktai: 'Chaktai', arial_beel: 'Arial Beel' } as const;
export const ROLES = { inspector: 'field-inspector', reviewer: 'upazila-reviewer', admin: 'agency-admin' } as const;

/** What the page itself reported while a test ran: errors in the console, exceptions, and server answers of 500 and up. */
export interface Trouble {
  all: string[];
  /** these belong to the test: a refused login or a broken answer is written to the console by the browser itself */
  expected: RegExp[];
}

/** Layers that a server can be without, as this one is: the app asks, is told 404, and says so on the page. */
const NOT_INSTALLED = [/status of 404 .*\/api\/v1\/reference\/(osm-waterways|osm-wetlands|admin-boundaries|surface-water|water-persistence|terrain|soil|basemap|erosion-probability|real-erosion|cegis-2026|cegis-hotspots)\//];

export const test = base.extend<{ trouble: Trouble; lang: 'en' | 'bn' }>({
  lang: ['en', { option: true }],
  trouble: [
    async ({ page }, use) => {
      const trouble: Trouble = { all: [], expected: [...NOT_INSTALLED] };
      page.on('pageerror', (error) => trouble.all.push(`exception: ${error.message}`));
      page.on('console', (message) => message.type() === 'error' && trouble.all.push(`console: ${message.text()} ${message.location().url}`));
      page.on('response', (answer) => answer.status() >= 500 && trouble.all.push(`server ${answer.status()}: ${answer.url()}`));
      // a layer that is not installed has a reason of its own; the bare "Not Found" means that no such address exists
      const looked: Array<Promise<unknown>> = [];
      page.on('response', (answer) => {
        if (answer.status() !== 404 || !new URL(answer.url()).pathname.startsWith('/api/')) return;
        looked.push(answer.json().then((body) => body?.detail === 'Not Found' && trouble.all.push(`no such address on the server: ${answer.url()}`), () => {}));
      });
      await use(trouble);
      await Promise.all(looked);
      expect(trouble.all.filter((line) => !trouble.expected.some((known) => known.test(line)))).toEqual([]);
    },
    { auto: true },
  ],
  page: async ({ page, lang }, use) => {
    await page.addInitScript((wanted) => {
      if (!sessionStorage.getItem('e2e')) {
        sessionStorage.setItem('e2e', '1');
        localStorage.setItem('hydrolens_lang', wanted);
        localStorage.setItem('hydrolens_guide_dismissed', '1');
      }
    }, lang);
    await use(page);
  },
});

export const stage = (page: Page, name: Stage) => page.locator(`#stage-${name}`);

/** Opens an address of the app and waits until that screen stands. */
export async function open(page: Page, name: Stage, place?: string) {
  await page.goto(`/#/${name === 'hero' ? '' : name}${place ? `/${place}` : ''}`);
  await expect(stage(page, name)).toHaveClass(/is-on/);
  await expect(stage(page, name).locator('.stage-loading')).toHaveCount(0);
}

export async function logIn(page: Page, role: keyof typeof ROLES) {
  await open(page, 'ops');
  await page.getByLabel('Login name').fill(ROLES[role]);
  await page.getByLabel('Password', { exact: true }).fill(process.env.E2E_PASSWORD!);
  await stage(page, 'ops').getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByLabel('Login name')).toHaveCount(0);
}

/** Serious accessibility faults of what is on screen, as short lines that can be read in a failed test. */
export async function accessibilityFaults(page: Page, within?: string): Promise<string[]> {
  const builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  const { violations } = await (within ? builder.include(within) : builder).analyze();
  // Two reports from nearly the same spot overlap on the small map. WCAG 2.5.8 allows it: each is also a full row in the list.
  const pin = (id: string, html: string) => id === 'target-size' && html.includes('Go to the report');
  return violations.flatMap((v) => v.nodes.filter((n) => !pin(v.id, n.html)).map((n) => `${v.id}: ${n.target.join(' ')} | ${(n.failureSummary ?? '').split('\n')[1]?.trim()}`));
}

/** Parts of the page that reach past the side of the window, where nobody can see or press them. */
export const pastTheEdge = (page: Page) =>
  page.evaluate(() => {
    const wide = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > wide + 1) out.push(`page is ${document.documentElement.scrollWidth} wide`);
    for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, h1, h2, h3, p, summary')) {
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || (box.right <= wide + 1 && box.left >= -1)) continue;
      if (el.closest('[aria-hidden="true"], .sr-only, .skip-link, .leaflet-container')) continue;
      // inside something that scrolls sideways it can be reached
      let up = el.parentElement;
      while (up && !(up.scrollWidth > up.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(up).overflowX))) up = up.parentElement;
      if (!up) out.push(`${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40)}" ${Math.round(box.left)}..${Math.round(box.right)} of ${wide}`);
    }
    return out;
  });
