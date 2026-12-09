# Declarative Zero-VDOM JSX Rendering (`/dom`)

The **`@pravosleva/reactive-engine/dom`** subpath (`~2.2 kB` Gzip) provides a thin declarative rendering layer directly over the real DOM without a Virtual DOM, tree diffing, or extra memory allocations.

The key difference from React and traditional VDOM libraries is that **a component function executes only once upon mounting**. Reactive signals and getter functions are bound directly to specific `Text` nodes, DOM attributes, or individual CSS properties, updating only the exact target node in **O(1)** time.

## TypeScript JSX Setup (`tsconfig.json`)

To use JSX without React, configure the JSX import source in `tsconfig.json` (or add the pragma `/** @jsxImportSource @pravosleva/reactive-engine/dom */` at the top of your file):

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pravosleva/reactive-engine/dom"
  }
}
```

## Basic Pattern: Direct Signal Bindings

You can pass a signal (`count`), a computed property (`isEven`), or a getter function `() => ...` directly into JSX:

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { mount } from '@pravosleva/reactive-engine/dom'

const engine = new ReactiveEngine()
const count = engine.signal(0)
const isEven = engine.computed(() => count.value % 2 === 0)

const Counter = () => (
  <div class="counter-card">
    {/* Updates only the Text node inside <h3> */}
    <h3>Count: {count}</h3>

    {/* Updates only style.color and the text inside <p> */}
    <p style={{ color: () => (isEven.value ? '#10b981' : '#f59e0b') }}>
      {() => (isEven.value ? 'Even number' : 'Odd number')}
    </p>

    <button type="button" onClick={() => { count.value += 1 }}>
      Increment
    </button>
  </div>
)

const mounted = mount(document.getElementById('app')!, Counter, engine)
// Unmount the tree and dispose all subscriptions when no longer needed:
// mounted.unmount()
```

## Connecting Services to JSX via `domInject`

Business logic, timers, polling loops, and network requests should remain encapsulated inside isolated services (`BaseREServiceEnhanced` or `AbstractService`), while JSX components resolve them via `domInject`:

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { BaseREServiceEnhanced, ReactiveEngine } from '@pravosleva/reactive-engine'
import { domInject, mount } from '@pravosleva/reactive-engine/dom'

class TelemetryService extends BaseREServiceEnhanced {
  public readonly status = this.engine.signal<'idle' | 'live'>('idle')
  public readonly packets = this.engine.signal(0)

  public startStream(): void {
    this.status.value = 'live'
    this.packets.value += 1
  }
}

const TelemetryHud = () => {
  const telemetry = domInject(TelemetryService)

  return (
    <header class="hud">
      <span>Status: <strong>{telemetry.status}</strong></span>
      <span>Packets received: {telemetry.packets}</span>
      <button type="button" onClick={() => telemetry.startStream()}>
        Send Packet
      </button>
    </header>
  )
}

mount(document.getElementById('hud')!, TelemetryHud, new ReactiveEngine())
```

## Conditional Rendering (`Show`) & Keyed Lists (`For`)

* **`<Show when={...} fallback={...}>`** — mounts the active branch inside an isolated reactive scope. When the condition toggles, the previous branch and all of its inner effects are automatically disposed with zero memory leaks.
* **`<For each={...} keyFn={...}>`** — reconciles items by `keyFn`, reuses existing DOM elements and their inner subscriptions, uses batch insertion via `DocumentFragment` on initial mount, and cleans up removed ranges via `Range.deleteContents()`.

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { For, Show, mount } from '@pravosleva/reactive-engine/dom'

interface FlightItem {
  hex: string
  callsign: string
  alt: number
}

const engine = new ReactiveEngine()
const flights = engine.signal<FlightItem[]>([
  { hex: 'a101', callsign: 'DAL934', alt: 12400 },
  { hex: 'b202', callsign: 'JBU281', alt: 28500 },
])
const selectedHex = engine.signal<string | null>(null)

const FlightList = () => (
  <div>
    <Show
      when={() => flights.value.length > 0}
      fallback={<p>No active aircraft in sector</p>}
    >
      <ul class="flight-list">
        <For each={flights} keyFn={(f) => f.hex}>
          {(flight) => (
            <li
              class={() => (selectedHex.value === flight.hex ? 'selected' : '')}
              onClick={() => { selectedHex.value = flight.hex }}
            >
              <strong>{flight.callsign}</strong> — {flight.alt} ft
            </li>
          )}
        </For>
      </ul>
    </Show>
  </div>
)

mount(document.getElementById('list')!, FlightList, engine)
```

## Buildless Usage (Vanilla JS + UMD)

The renderer is also exposed as a standard hyperscript helper `h(tag, props, ...children)` requiring no JSX compilation:

```javascript
const { ReactiveEngine, h, Show, For, mount } = window.ReactiveEngineLib

const engine = new ReactiveEngine()
const name = engine.signal('Pilot')

const App = () =>
  h(
    'div',
    { class: 'greeting' },
    'Welcome, ',
    h('strong', null, name),
    '!'
  )

mount(document.getElementById('app'), App, engine)
```

::: tip An Alternate Timeline of Early React
If you look at buildless code written with `h()`, it bears a striking resemblance to early React from the `React.createElement` era — except from an alternate timeline where React started with fine-grained signals instead of a Virtual DOM. Here, a component runs only once as a DOM blueprint constructor, and from that point on every signal directly drives its own `Text` node, attribute, or CSS property — with no `memo`, dependency arrays, or component re-renders.
:::

## Anti-Patterns & Best Practices

* **Avoid reading `.value` directly in the component body outside a getter:** A component body runs only once. Writing `<span>{count.value}</span>` freezes the initial `0` forever. Always pass either the signal itself (`<span>{count}</span>`) or a getter function (`<span>{() => count.value * 2}</span>`).
* **Use `onCleanup` / `onMount` for manual listeners:** Whenever you manually attach a global listener such as `window.addEventListener` inside a component, register its teardown with `onCleanup(() => window.removeEventListener(...))` from `@pravosleva/reactive-engine/dom`.
