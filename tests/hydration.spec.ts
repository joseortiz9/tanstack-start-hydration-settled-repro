import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/**
 * React reports hydration failures as minified codes in a production build:
 *   418 hydration failed / server HTML didn't match
 *   419 the server could not finish this Suspense boundary
 *   422 error hydrating this Suspense boundary, switched to client rendering
 *   423 error hydrating, root switched to client rendering
 */
const HYDRATION_ERROR = /Minified React error #(418|419|422|423)/

function collectErrors(page: Page) {
  const errors: Array<string> = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  return errors
}

type SettleEvent = {
  label: string
  t: number
  hydrated: boolean | null
  streamEnded: boolean | null
  search: string
}

const timeline = (page: Page) =>
  page.evaluate(() => (window as any).__timeline as Array<SettleEvent>)

test.describe('the hydration-settle window', () => {
  test('exists, and the app writes history inside it', async ({ page }) => {
    await page.goto('/repro?modal=does-not-exist')
    await expect(page.getByTestId('late')).toBeVisible()

    const events = await timeline(page)
    const write = events.find((e) => e.label === 'about to replaceState')
    const settled = events.find((e) => e.label.startsWith('settled'))

    expect(write, 'the app performed its cosmetic history write').toBeTruthy()
    expect(settled, 'the document eventually settled').toBeTruthy()

    // This is the whole problem in two assertions: at the moment of the write the
    // document is hydrated but the stream has NOT ended — exactly the state that
    // `$_TSR.c()` computes internally and never exposes.
    expect(write!.hydrated).toBe(true)
    expect(write!.streamEnded).not.toBe(true)

    // And the window is wide: seconds, not microseconds.
    expect(settled!.t - write!.t).toBeGreaterThan(1000)
  })

  test('is only observable by polling the private $_TSR global', async ({ page }) => {
    await page.goto('/repro?modal=settings', { waitUntil: 'commit' })

    // While the stream is open the private global is present and self-describing:
    // it is already tracking `hydrated`, which is half of the signal we want.
    await expect
      .poll(() =>
        page.evaluate(() => ({
          tsr: typeof (window as any).$_TSR,
          hydrated: (window as any).$_TSR?.hydrated ?? null,
        })),
      )
      .toEqual({ tsr: 'object', hydrated: true })

    // The other half — "stream ended" — is tracked on the same private object, and
    // the moment both are true the object deletes itself. An app that wants to
    // observe that moment has to poll for the disappearance of a private global.
    await expect(page.getByTestId('late')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => typeof (window as any).$_TSR))
      .toBe('undefined')
  })
})

test.describe('the cost of a cosmetic history write', () => {
  test('a mid-hydration replaceState triggers an extra full router load', async ({
    page,
  }) => {
    await page.goto('/repro?modal=does-not-exist')
    await expect(page.getByTestId('late')).toBeVisible()

    const count = await page.evaluate(() => (window as any).__beforeLoadCount ?? 0)
    // The control run below does zero client-side loads. This one does a full load
    // that exists only because a cosmetic URL write went through the patched
    // `history.replaceState`.
    expect(count).toBeGreaterThanOrEqual(1)

    const events = await timeline(page)
    const load = events.find((e) => e.label.startsWith('beforeLoad'))
    const settled = events.find((e) => e.label.startsWith('settled'))

    expect(load, 'the load happened').toBeTruthy()
    expect(load!.streamEnded, 'and it happened before the stream ended').not.toBe(true)
    expect(
      settled!.t - load!.t,
      'the load ran this many ms before the document settled',
    ).toBeGreaterThan(1000)
  })

  test('the identical page without the write does not pay for it', async ({ page }) => {
    await page.goto('/repro?modal=settings')
    await expect(page.getByTestId('late')).toBeVisible()

    const count = await page.evaluate(() => (window as any).__beforeLoadCount ?? 0)
    expect(count).toBe(0)
  })
})

test.describe('React hydration errors', () => {
  test('the canary proves this harness can observe them', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/canary')
    await expect(page.getByTestId('where')).toBeVisible()
    await expect.poll(() => errors.join('\n')).toMatch(HYDRATION_ERROR)
  })

  test('the repro itself does NOT throw one on these versions', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/repro?modal=does-not-exist')
    await expect(page.getByTestId('late')).toBeVisible()

    // Documented finding, not an aspiration: on the versions pinned in package.json
    // React 19 absorbs the mid-hydration re-render without a hydration error. See
    // the README — the #418/#419 crash from the original report did not reproduce.
    expect(errors.join('\n')).not.toMatch(HYDRATION_ERROR)
  })
})
