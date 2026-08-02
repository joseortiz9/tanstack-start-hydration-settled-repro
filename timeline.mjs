/**
 * Prints the hydration timeline for both cases against a running production server:
 *
 *   pnpm build && pnpm start        # in one terminal
 *   node timeline.mjs               # in another
 *
 * The interesting column is `streamEnded`: it is still null when the app performs
 * its history write, and the document does not settle until seconds later.
 */
import { chromium } from '@playwright/test'

// `renderRouterToStream` calls `isbot(user-agent)` and serves bots a fully buffered
// document instead of streaming it. Playwright's default UA says "HeadlessChrome",
// which isbot classifies as a bot — with the default UA nothing streams at all.
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const base = process.argv[2] ?? 'http://localhost:3000'
const browser = await chromium.launch()

for (const modal of ['does-not-exist', 'settings']) {
  const page = await browser.newPage({ userAgent: UA })
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))

  await page.goto(`${base}/repro?modal=${modal}`, { waitUntil: 'commit' })
  await page.waitForTimeout(6000)

  const out = await page.evaluate(() => ({
    timeline: window.__timeline ?? [],
    beforeLoadCount: window.__beforeLoadCount ?? 0,
  }))

  console.log(`\n=== /repro?modal=${modal} ===`)
  console.log(`client-side beforeLoad runs: ${out.beforeLoadCount}`)
  console.log(`React errors: ${errors.length ? errors.join(' | ') : 'none'}`)
  for (const e of out.timeline) {
    console.log(
      `  ${String(e.t).padStart(5)}ms  hydrated=${String(e.hydrated).padEnd(5)} ` +
        `streamEnded=${String(e.streamEnded).padEnd(5)} ${e.label}`,
    )
  }
  await page.close()
}

await browser.close()
