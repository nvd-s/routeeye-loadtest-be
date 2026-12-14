const { defineConfig, devices } = require('@playwright/test');
const crypto = require('node:crypto');
process.env.ROUTEEYE_E2E_SESSION ||= crypto.randomUUID();
const visualUI = process.argv.some(arg => arg === '--ui' || /^--ui-(host|port)(=|$)/.test(arg));

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'https://dev.routeeye.io';
const target = new URL(baseURL);
if (target.origin !== 'https://dev.routeeye.io' && !(
  ['localhost', '127.0.0.1'].includes(target.hostname) && ['http:', 'https:'].includes(target.protocol)
)) throw new Error('Playwright tests support the dev site or localhost only.');

module.exports = defineConfig({
  testDir: './test/e2e',
  testMatch: '**/*.spec.cjs',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  globalTeardown: require.resolve('./test/e2e/support/teardown.cjs'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  outputDir: 'test-results',
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    baseURL,
    // UI mode needs traces for action replay and page snapshots. Artifacts stay Git-ignored.
    trace: visualUI ? 'on' : 'off',
    screenshot: 'off',
    video: 'off',
    navigationTimeout: 20_000,
    actionTimeout: 10_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }],
});
