import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests drive a real browser against the complete stack: web, API, MySQL and simulator.
 * Start it first with `docker compose up -d --build`. E2E_BASE_URL targets another deployment.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 150_000,
  expect: { timeout: 15_000 },
  workers: 1, // The scenarios share one database.
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:8080',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
    // Set only where browsers are installed outside of Playwright's own cache.
    launchOptions: { executablePath: process.env['PW_CHROMIUM'] || undefined },
  },
});
