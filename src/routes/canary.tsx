import { createFileRoute } from '@tanstack/react-router'

/**
 * Positive control. This renders different markup on the server and the client, which
 * is a guaranteed React hydration mismatch. It exists so the test harness can prove it
 * is capable of observing React hydration errors at all — a "clean" result on the real
 * repro means nothing if the harness is blind.
 */
export const Route = createFileRoute('/canary')({ component: Canary })

function Canary() {
  const where = typeof window === 'undefined' ? 'server' : 'client'
  return (
    <main>
      <h1>Hydration canary</h1>
      <p data-testid="where">rendered on the {where}</p>
    </main>
  )
}
