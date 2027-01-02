import { randomUUID } from 'node:crypto';
import { defineConfig } from '@playwright/test';

/**
 * Browser tests of the built app, served by the real backend on a throwaway database (e2e/backend.py).
 *  - e2e/server: the browser talks to that backend, nothing in between.
 *  - e2e/mocked: answers are replaced on the way, to see what a visitor sees when something goes wrong.
 */
const port = Number((process.env.E2E_PORT ??= '8123'));
process.env.E2E_PASSWORD ??= `e2e-${randomUUID()}`; // for the accounts of the throwaway database; the workers inherit it
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'node_modules/.cache/e2e',
  workers: 1, // one backend with one database, and 3D scenes drawn without a graphics card
  timeout: 60_000,
  expect: { timeout: 12_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['json', { outputFile: 'node_modules/.cache/e2e-results.json' }]],
  use: {
    baseURL: origin,
    viewport: { width: 1280, height: 800 },
    timezoneId: 'Asia/Dhaka',
    locale: 'en-GB',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // the graphics card where there is one; E2E_SOFTWARE_GL=1 for computers without (much slower)
    launchOptions: { args: process.env.CI || process.env.E2E_SOFTWARE_GL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist'] },
  },
  projects: [
    { name: 'server', testMatch: 'server/*.spec.ts' },
    { name: 'mocked', testMatch: 'mocked/*.spec.ts' },
  ],
  webServer: {
    command: 'node e2e/start.mjs',
    url: `${origin}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
});
