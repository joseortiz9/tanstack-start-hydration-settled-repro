/**
 * Instrumentation for the hydration-settle window.
 *
 * `router-core` injects a bootstrap script that maintains `window.$_TSR`:
 *
 *   h() { this.hydrated = true;  this.c() }   // called by react-start's hydrateStart()
 *   e() { this.streamEnded = true; this.c() } // called when the SSR stream ends
 *   c() { this.hydrated && this.streamEnded && (delete self.$_TSR, delete self.$R.tsr) }
 *
 * `c()` is the exact moment "hydration complete AND stream ended". It is computed and
 * then used only to delete the global — there is no public way to observe it. The only
 * signal available to an app is polling for `typeof window.$_TSR === 'undefined'`,
 * which is both a private-API dependency and racy. This module does exactly that
 * polling so the tests can measure the window that apps cannot see.
 */

export type SettleEvent = {
  label: string
  /** ms since navigationStart */
  t: number
  hydrated: boolean | null
  streamEnded: boolean | null
  search: string
}

declare global {
  interface Window {
    $_TSR?: { hydrated?: boolean; streamEnded?: boolean }
    __timeline?: Array<SettleEvent>
    __beforeLoadCount?: number
    __sawTsr?: boolean
  }
}

export function record(label: string): void {
  if (typeof window === 'undefined') return
  window.__timeline ??= []
  window.__timeline.push({
    label,
    t: Math.round(performance.now()),
    hydrated: window.$_TSR?.hydrated ?? null,
    streamEnded: window.$_TSR?.streamEnded ?? null,
    search: window.location.search,
  })
}

/** True while the document is hydrated but the SSR stream has not ended yet. */
export function isInSettleWindow(): boolean {
  if (typeof window === 'undefined') return false
  return window.$_TSR?.hydrated === true && !window.$_TSR.streamEnded
}

/** Watch the private global so we can record when the settle moment actually happens. */
export function watchSettle(): void {
  if (typeof window === 'undefined' || window.__sawTsr !== undefined) return
  window.__sawTsr = false
  const id = setInterval(() => {
    if (window.$_TSR) window.__sawTsr = true
    if (window.__sawTsr && typeof window.$_TSR === 'undefined') {
      record('settled ($_TSR deleted)')
      clearInterval(id)
    }
  }, 5)
}
