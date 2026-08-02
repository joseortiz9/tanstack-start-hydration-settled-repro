import { Await, createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { record, watchSettle } from '../settle'

/** The only modal this app knows how to open. Anything else is a stale/invalid param. */
const VALID_MODALS = ['settings']

/** When the first streamed boundary resolves. It hydrates while the stream is open. */
const EARLY_MS = 150

/** When the last streamed boundary resolves. This is what holds the stream open. */
const DEFAULT_HOLD_MS = 4000

/**
 * The router's SSR transform holds a tail buffer (64KB) while it waits to inject its
 * bootstrap scripts. A small document is swallowed whole by that buffer and never
 * streams progressively, so the shell has to be big enough to force a real flush.
 * Without this the client bundle only arrives once the stream is already over, and
 * there is no hydration window at all.
 */
const SHELL_PADDING_ROWS = 4000

const after = <T,>(ms: number, value: T) =>
  new Promise<T>((resolve) => {
    setTimeout(() => resolve(value), ms)
  })

export const Route = createFileRoute('/repro')({
  // Only echo back params that were actually provided. Emitting defaults here would
  // make the router normalize the URL with a 307 on every request, which adds a
  // redirect that has nothing to do with what is being demonstrated.
  validateSearch: (search: Record<string, unknown>) => {
    const out: { modal?: string; hold?: number } = {}
    if (typeof search.modal === 'string') out.modal = search.modal
    if (search.hold !== undefined) {
      const n = Number(search.hold)
      if (Number.isFinite(n)) out.hold = n
    }
    return out
  },
  beforeLoad: () => {
    // Counts how many times the router ran a full load on the client. A cosmetic
    // replaceState should cost zero of these; it costs one.
    if (typeof window !== 'undefined') {
      window.__beforeLoadCount = (window.__beforeLoadCount ?? 0) + 1
      record(`beforeLoad #${window.__beforeLoadCount}`)
    }
  },
  loaderDeps: ({ search }) => ({ hold: search.hold ?? DEFAULT_HOLD_MS }),
  loader: ({ deps }) => ({
    // Neither promise is awaited: Start streams both, so the SSR response — and
    // therefore hydration — is still in flight until `hold` elapses.
    early: after(EARLY_MS, 'early chunk'),
    late: after(deps.hold, 'late chunk'),
  }),
  component: Repro,
})

function Repro() {
  const { modal } = Route.useSearch()
  const { early, late } = Route.useLoaderData()

  watchSettle()

  useEffect(() => {
    record('route effect ran')

    if (!modal || VALID_MODALS.includes(modal)) return

    // A purely cosmetic URL cleanup: drop a modal param this app cannot open. It
    // touches no route-owned state. But `@tanstack/history` monkey-patches
    // `history.replaceState` and `Transitioner` does `history.subscribe(router.load)`,
    // so this fires a full `router.load()` — matchRoutes + beforeLoad — while the
    // boundaries below are still hydrating from a stream that has not ended.
    //
    // The effect has no way to know it should wait: there is no public signal for
    // "hydration settled". That is what this repro is about.
    record('about to replaceState')
    const url = new URL(window.location.href)
    url.searchParams.delete('modal')
    window.history.replaceState(null, '', url)
    record('replaceState returned')
  }, [])

  return (
    <main>
      <h1>Hydration settle repro</h1>

      <p>
        modal param (in the shell):{' '}
        <b data-testid="modal-outside">{modal ?? 'none'}</b>
      </p>

      {/* Padding forces the shell past the router's tail buffer so it really streams. */}
      <div hidden>
        {Array.from({ length: SHELL_PADDING_ROWS }, (_, i) => (
          <p key={i}>shell padding row {i}</p>
        ))}
      </div>

      <Await promise={early} fallback={<p data-testid="early-pending">early…</p>}>
        {(value) => (
          <section data-testid="early">
            <p>
              {value} — this boundary streams in at ~{EARLY_MS}ms and hydrates while
              the stream is still open.
            </p>
          </section>
        )}
      </Await>

      <Await promise={late} fallback={<p data-testid="late-pending">late…</p>}>
        {(value) => (
          <section data-testid="late">
            <p>{value} — the stream ends here.</p>
          </section>
        )}
      </Await>
    </main>
  )
}
