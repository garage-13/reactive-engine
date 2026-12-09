# Signal-Driven Client-Side Routing (`@pravosleva/reactive-engine/router`)

The **`@pravosleva/reactive-engine/router`** module (`~1.4 kB` Gzip) implements declarative SPA navigation on top of core reactive signals and the Zero-VDOM `/dom` renderer.

Every route state property (`path`, `params`, `query`, `matched`) is a standard `ISignalLike`, meaning you can read it directly inside JSX components, `AbstractService` classes, or `computed` derivations.

## Initializing the Router (`createRouter`)

The router supports two modes:
* **`history`** (default) — uses the HTML5 History API (`pushState` / `popstate`) with optional `base` path prefix support.
* **`hash`** — uses `window.location.hash` (`#/flight/a8304e`), ideal for static hosting, GitHub Pages, or standalone local HTML files without server-side fallback configuration.

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { mount } from '@pravosleva/reactive-engine/dom'
import {
  createRouter,
  useRouter,
  RouterView,
  Link,
} from '@pravosleva/reactive-engine/router'

const engine = new ReactiveEngine()

const HomePage = () => (
  <section>
    <h2>Airspace Overview</h2>
    <p>Select a flight from the list to inspect live telemetry.</p>
  </section>
)

const FlightDetailsPage = () => {
  const router = useRouter()

  return (
    <section>
      <h2>Aircraft Details: {() => router.params.value.hex}</h2>
      <p>Active tab: {() => router.query.value.tab ?? 'general'}</p>
      <button type="button" onClick={() => router.back()}>
        ← Back
      </button>
    </section>
  )
}

const router = createRouter({
  engine,
  mode: 'hash',
  routes: [
    { path: '/', component: HomePage },
    { path: '/flight/:hex', component: FlightDetailsPage },
    { path: '*', component: () => <div>404 — Page Not Found</div> },
  ],
})

const App = () => (
  <div class="app-shell">
    <nav class="top-nav">
      <Link to="/" exact activeClass="is-active">
        Radar
      </Link>
      <Link to="/flight/a8304e?tab=route" activeClass="is-active">
        Flight A8304E
      </Link>
    </nav>

    <main>
      <RouterView router={router} fallback={<div>Route not found</div>} />
    </main>
  </div>
)

mount(document.getElementById('app')!, App, engine)
```

## Navigation Guards (`beforeEnter`) & Redirects

Each route definition accepts a synchronous `beforeEnter(ctx)` guard receiving `{ path, params, query }`:
* returning `true` allows navigation;
* returning `false` cancels navigation;
* returning a path string (e.g. `'/login'`) triggers an automatic redirect (`replaceState`).

```typescript
const router = createRouter({
  engine,
  routes: [
    { path: '/login', component: LoginPage },
    {
      path: '/admin',
      beforeEnter: () => (authService.isAuthenticated.value ? true : '/login'),
      component: AdminPanelPage,
    },
  ],
})
```

## Page Scope Lifecycle in `<RouterView>`

When navigating from one route to another, `<RouterView>` automatically calls `disposeScope` on the outgoing page component:
* all JSX bindings, nested `<Show>`, `<For>`, and `onCleanup` hooks of the previous page are disposed immediately;
* the navigation bar (`<Link>`) is **not re-rendered** — only the `.active` CSS class on the matching `<a>` element updates.

## Service Integration (`AbstractService`)

Because `router.params` and `router.query` are standard signals, you can pass them directly as reactive dependencies into `engine.resource()` inside a service:

```typescript
class FlightDetailsService extends AbstractService {
  private readonly router = useRouter()

  public readonly detailsResource = this.engine.resource(
    async (hex, signal) => {
      if (!hex) return null
      const res = await fetch(`/api/flights/${hex}`, { signal })
      return res.json()
    },
    () => this.router.params.value.hex,
    'flight:details'
  )
}
```
