import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'off',
    // Required. `renderRouterToStream` calls `isbot(user-agent)` and serves bots a
    // fully buffered document via `onAllReady` instead of streaming it. Playwright's
    // default UA says "HeadlessChrome", which isbot classifies as a bot — so without
    // this override the SSR response never streams and the bug cannot occur at all.
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // The bug only exists in a production build: React reports hydration failures as
  // minified error codes, and the dev server's extra client work changes the timing.
  webServer: {
    command: 'pnpm build && pnpm start',
    url: 'http://localhost:3000',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
