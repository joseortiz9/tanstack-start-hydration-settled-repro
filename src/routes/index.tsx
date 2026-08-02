import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <main>
      <h1>TanStack Start — “hydration settled” repro</h1>
      <p>
        Minimal example for{' '}
        <a href="https://github.com/TanStack/router/issues/7915">
          TanStack/router#7915
        </a>
        . Run against a <b>production</b> build (<code>pnpm build</code>, then{' '}
        <code>pnpm start</code>). See the README for what does and does not
        reproduce.
      </p>

      <ul>
        <li>
          <a href="/repro?modal=does-not-exist">/repro?modal=does-not-exist</a> —
          invalid param, so a mount effect scrubs it with <code>replaceState</code>{' '}
          while the stream is still open. Costs a full <code>router.load()</code>.
        </li>
        <li>
          <a href="/repro?modal=settings">/repro?modal=settings</a> — valid param, so
          the effect performs no write. Control.
        </li>
        <li>
          <a href="/canary">/canary</a> — deliberate hydration mismatch, to prove
          React errors are observable here at all.
        </li>
      </ul>

      <p>
        These are plain <code>&lt;a&gt;</code> links on purpose: the window only
        exists during a full-document load, never on a client-side navigation.
      </p>

      <p>
        Run <code>node timeline.mjs</code> against a running server to see when the
        document actually settles.
      </p>
    </main>
  )
}
