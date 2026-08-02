# Minimal example for TanStack/router#7915

A complete minimal example for
[TanStack/router#7915 — *Expose a public "hydration settled" signal*](https://github.com/TanStack/router/issues/7915),
requested by @schiller-manuel.

It demonstrates the use case: **an app needs to perform exactly one cosmetic
`history` write after a full-document load, and has no way to know when that is
safe.**

## Findings up front

Two of the three claims in the original issue reproduce on current versions. One
does not, and this repo is explicit about that.

| Claim | Result |
| --- | --- |
| The "hydrated but stream not ended" window exists, and is seconds wide | ✅ reproduces |
| A cosmetic `replaceState` inside it triggers a full `router.load()` | ✅ reproduces |
| That re-render makes React throw #418/#419 | ❌ **did not reproduce** |

The React crash from the original report did **not** reproduce on
`@tanstack/react-start@1.168.34` / `react-router@1.170.18` /
`router-core@1.171.15` / `react@19.2.8`. React 19 absorbs the mid-hydration
re-render. See [What did not reproduce](#what-did-not-reproduce) — the harness is
verified capable of detecting hydration errors, so this is a real negative, not a
blind test.

The API request stands on the first two rows: the signal exists internally, apps
need it, and there is no public way to read it.

## Run it

```bash
pnpm install
pnpm test          # builds, boots a production server, runs the assertions
```

Or look at the timeline directly:

```bash
pnpm build
pnpm start         # one terminal
node timeline.mjs  # another
```

## The measured timeline

Real output of `node timeline.mjs`:

```
=== /repro?modal=does-not-exist ===
client-side beforeLoad runs: 1
React errors: none
     73ms  hydrated=true  streamEnded=null  route effect ran
     73ms  hydrated=true  streamEnded=null  about to replaceState
     73ms  hydrated=true  streamEnded=null  beforeLoad #1
     74ms  hydrated=true  streamEnded=null  replaceState returned
   4033ms  hydrated=null  streamEnded=null  settled ($_TSR deleted)

=== /repro?modal=settings ===
client-side beforeLoad runs: 0
React errors: none
     44ms  hydrated=true  streamEnded=null  route effect ran
   4004ms  hydrated=null  streamEnded=null  settled ($_TSR deleted)
```

Read the `streamEnded` column. At **73ms** the document is hydrated
(`hydrated=true`) but the SSR stream has not ended (`streamEnded=null`), and it
stays that way until **4033ms**. That ~4 second gap is the window the issue is
about — and it is exactly the state `$_TSR.c()` computes internally:

```js
// packages/router-core/src/ssr/tsrScript.ts
c() { this.hydrated && this.streamEnded && (delete self.$_TSR, delete self.$R.tsr) }
```

`c()` knows the answer. It uses it only to delete the global.

## What the app cannot do

The route's cleanup effect drops a modal query param the app cannot open. It is
cosmetic — no route-owned state changes:

```ts
const url = new URL(window.location.href)
url.searchParams.delete('modal')
window.history.replaceState(null, '', url)
```

`@tanstack/history` monkey-patches `history.replaceState`
([`index.js`](https://github.com/TanStack/router/blob/main/packages/history/src/index.ts):
the patched function calls `onPushPop('REPLACE')` after the native call), and
`Transitioner` does `router.history.subscribe(router.load)`. So that write costs a
full `router.load()`:

- `?modal=does-not-exist` → **1** client-side `beforeLoad`, at 73ms, ~3.96s before settle
- `?modal=settings` (no write) → **0** client-side `beforeLoad`

The effect has no way to defer until it is safe. `useEffect` / `onMount` are
strictly weaker: a component mounts and runs effects while sibling Suspense
boundaries are still hydrating from a stream that has not ended. "Settled" is a
document-level fact, and only the router knows it.

The only available signal is polling for the disappearance of a private global:

```ts
// private API, and racy
const settled = () =>
  new Promise<void>((resolve) => {
    const id = setInterval(() => {
      if (typeof window.$_TSR === 'undefined') { clearInterval(id); resolve() }
    }, 5)
  })
```

`tests/hydration.spec.ts` asserts that this is the only thing that works.

## What did not reproduce

The original report claimed React #418/#419. That did not happen here, across 64
timing combinations:

- boundary resolve time: 80 / 150 / 300 / 400 / 600ms
- delay before the `replaceState`: 0 / 60 / 100 / 120 / 160 / 200 / 240 / 280 / 320 / 350 / 400 / 500 / 600 / 700 / 1000ms
- CPU throttling: 1× / 4× / 6× / 10× / 20×
- an async `beforeLoad` (simulating an authed load): 0 / 80 / 200 / 400ms
- a ~20,000-node subtree inside the streamed boundary, to widen its hydration

All clean. React 19 appears to handle an update that lands on a
dehydrated-or-hydrating boundary by client-rendering it, without surfacing an
error.

**The harness is not blind.** `/canary` renders deliberately mismatched markup and
the same listeners catch it:

```
Minified React error #418; visit https://react.dev/errors/418?args[]=text&args[]=
```

That canary is asserted in the test suite, so a future regression that silences
error capture will fail rather than pass quietly.

## How this repro is built

Two things are non-obvious, and without either the window does not exist at all:

1. **The user agent must not look like a bot.** `renderRouterToStream` calls
   `isbot(request.headers.get('User-Agent'))` and serves bots a fully buffered
   document via `onAllReady` instead of streaming. Playwright's default UA says
   `HeadlessChrome`, which isbot classifies as a bot — so with the default UA
   nothing streams and nothing reproduces. `playwright.config.ts` overrides it.

2. **The shell must be big enough to actually flush.** `transformStreamWithRouter`
   holds a tail buffer (`MAX_TAIL_CHARS = 64 * 1024`) while waiting to inject its
   bootstrap. A small document is swallowed whole and delivered in one chunk at the
   end, so the client bundle arrives only after the stream is over. The route pads
   the shell to force a real progressive flush. Measured, with padding:

   ```
   0.004s  [0..150206]        shell + both fallbacks + client module script
   0.152s  [150206..151452]   early boundary content + $RC swap
   4.003s  [151452..151811]   late boundary + $_TSR.e()  ← stream ends
   ```

## Proposed API (unchanged from the issue)

1. `router.hydrationSettled: Promise<void>`, resolving where `c()` fires (already
   resolved for a client-side navigation into a fresh document).
2. `createRouter({ onHydrationSettled: () => void })`.
3. `whenHydrationSettled(): Promise<void>` exported from `@tanstack/react-router`.

(1) composes best with effects:

```ts
useEffect(() => {
  router.hydrationSettled.then(scrub)
}, [])
```

The internal change looks small: have `c()` resolve a controlled promise
(`createControlledPromise` is already used nearby) before deleting the global, and
keep the deletion as-is.

## Layout

| Path | What it is |
| --- | --- |
| `src/routes/repro.tsx` | The route: two streamed boundaries, a cosmetic `replaceState` in a mount effect |
| `src/routes/canary.tsx` | Positive control — a deliberate hydration mismatch |
| `src/settle.ts` | Instrumentation that polls the private `$_TSR` |
| `tests/hydration.spec.ts` | The assertions |
| `timeline.mjs` | Prints the timeline above |

## Versions

Pinned in `package.json` to match the original report:

```
@tanstack/react-start   1.168.34   (report: 1.168.32 — only dependency bumps between)
@tanstack/react-router  1.170.18   (report: 1.170.18)
@tanstack/router-core   1.171.15   (report: 1.171.15)
react / react-dom       19.2.8
```
