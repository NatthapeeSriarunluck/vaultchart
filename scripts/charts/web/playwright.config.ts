// Browser tests. Run them with `scripts/py -m scripts.charts.browser`, which starts the app on the fixtures and
// passes its two addresses in VC_MAIN and VC_SHORT.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  outputDir: 'test-results',
  reporter: 'list',
  use: {
    baseURL: process.env.VC_MAIN,
    browserName: 'chromium',
    channel: process.env.CI ? 'chromium' : 'chrome',      // CI installs its own Chromium, all of it: the small one made for tests measures text otherwise, and four tests failed on that. Elsewhere use the installed Chrome
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'Asia/Bangkok',
    contextOptions: { reducedMotion: 'reduce' },
    serviceWorkers: 'block',
    trace: 'off',      // recording costs a fifth of the CPU; scripts/charts/browser.py repeats what failed with a trace
  },
});
