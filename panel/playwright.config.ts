import { defineConfig } from '@playwright/test';

// Runs against a started and seeded `docker compose up`. See CLAUDE.md.
export default defineConfig({
  testDir: 'e2e',
  // The tests share accounts, and logins are rate limited.
  workers: 1,
  use: {
    baseURL: process.env.PANEL_URL ?? 'http://localhost:8090',
    locale: 'sr-Latn-RS',
    timezoneId: 'Europe/Belgrade',
    // For machines with their own browser. Otherwise: pnpm exec playwright install chromium
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
});
