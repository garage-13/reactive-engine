# ReactiveEngine Core Framework

<div align="center">

![ReactiveEngine Logo](public/rocket-thruster-animated-120x120.svg)

A lightweight, ultra-performance, type-safe reactive engine built with TypeScript, featuring Dependency Injection and seamless multi-framework integration.

</div>

## Documentation & Instructions
- 🇬🇧 [In English](https://pravosleva.pro/reactive-engine/en)
- 🇷🇺 [Вводная документация на Русском](https://pravosleva.pro/reactive-engine)

_See also: [State of Reactivity](https://github.com/pravosleva/state-of-reactivity/blob/master/README.en.md) — Cross-Library Benchmarks & Report; [Live 3D Engine & Shooter Demo (PWA)](https://pravosleva.pro/reactive-3d-engine) — Experimental Three.js game engine powered by `@pravosleva/reactive-engine`._

## What Problems This Library Solves

When building large-scale frontend applications, developers constantly run into architectural bottlenecks imposed by built-in state tools. `@pravosleva/reactive-engine` is designed to elegantly solve the following pain points:

### 1. Unnecessary Over-Rendering
* **The Problem:** React Context API and traditional immutability-based stores (Redux/Zustand) force all components reading from that state slice to re-render whenever even a single deeply nested property changes.
* **The Solution:** Fine-grained reactivity. Components micro-subscribe only to the specific primitive signals they display. State mutations update strictly the necessary DOM nodes.

### 2. UI Tearing and Lags in React 18+
* **The Problem:** Under React Concurrent Mode, standard external state managers can lead to UI tearing, where different parts of the screen temporarily display asynchronous, mismatching data.
* **The Solution:** The `useReactiveValue` hook is built on top of native `useSyncExternalStore`. This ensures absolute cross-component synchronization, shielding your interface from glitches and tearing.

### 3. Expensive CPU Re-calculations
* **The Problem:** Heavy array filtration, sorting, or data analytics functions trigger re-evaluations on every parent re-render or whenever unrelated props shift.
* **The Solution:** Lazy `Computed` properties with O(1) computation caching. The logic evaluates *only* when its underlying dependency signals change.

### 4. Network Request Flooding (Race Conditions)
* **The Problem:** A user rapidly clicking through catalog filters or pagination options spawns cascades of overlapping network requests. An older, slower request might resolve *after* a newer one, overwriting fresh data (Race Condition).
* **The Solution:** The `Resource` utility automatically orchestrates native `AbortController` instances. Whenever dependency signals change, the previous pending fetch request is instantly cancelled at the browser's system level.

### 5. Cascading UI Updates (Render Cascades)
* **The Problem:** Updating 3–4 connected state parameters inside a single event handler prompts 3–4 sequential UI update ticks, clogging the Event Loop.
* **The Solution:** 100% out-of-the-box automatic batching. The engine bundles all consecutive synchronous and asynchronous modifications into a single microtask, triggering exactly 1 final unified re-render.

### 6. Memory Leaks in Dynamic Architectures
* **The Problem:** Dynamically instantiating computed properties (e.g., dynamically filtering an active tab) accumulates abandoned reactive effects in memory that continue to listen to global state updates forever.
* **The Solution:** Built-in memory cleanup and computation memoization inside the core engine. The library hooks automatically trigger `.destroy()` on component unmount, seamlessly purging dead reactive effects from RAM.

## Performance & Semantics (v3.x)

In **v3.0.0**, the reactive core has been rebuilt around doubly-linked intrusive lists (`NodeLink`), object pooling (`LinkPool`), and **O(1)** cursor-based dependency tracking — eliminating `Set` and `Map` allocations on hot paths.

### 1. Graph Semantics [reactive-framework-test-suite](https://github.com/johnsoncodehk/reactive-framework-test-suite)
Passes **159 out of 161** cross-framework correctness tests covering propagation, batching, error isolation, and garbage collection (**98.8% pass rate**, **100% coverage** — on par with `@vue/reactivity` 3.5.45).

### 2. Benchmark Comparison [js-reactivity-benchmark](https://github.com/transitive-bullshit/js-reactivity-benchmark)
Included in the maintained suite (contributed in [#18](https://github.com/transitive-bullshit/js-reactivity-benchmark/pull/18)) alongside 16 standalone JS signal engines (`alien-signals`, `Angular Signals`, `MobX`, `$mol_wire`, `Preact Signals`, `Solid`, `Svelte 5`, `Vue Reactivity`, and others). Each workload runs in an isolated Node.js process with correctness assertions across **Kairo**, **$mol**, **S.js**, **Dynamic graphs**, and **CellX** propagation shapes, ranking engines by the geometric mean of case-by-case ratios to the fastest engine (`1.00×` = fastest).

### 3. Cross-Ecosystem Research & Interactive Report ([state-of-reactivity](https://github.com/pravosleva/state-of-reactivity/blob/master/README.en.md))
Regularly updated comparative research across the JavaScript reactivity ecosystem (memory footprint, batch collider throughput, single-frame latency, and real-world UI framework benchmarks).

## Installation

Install the package via your favorite package manager:

```bash
yarn add @pravosleva/reactive-engine
```

### `peerDependencies`

```json
{
  "@angular/core": ">=16.0.0",
  "react": "^18.0.0 || ^19.2.0",
  "react-dom": "^18.0.0 || ^19.2.0",
  "vue": ">=3.2.0"
}
```

## Multi-Framework Usage Examples

<div>
<details>
<summary>React 18+ Integration (Click to expand)</summary>

```tsx
import { AbstractService } from '@pravosleva/reactive-engine'
import { ReactiveEngine } from '@pravosleva/reactive-engine/react'

class CounterLogic extends AbstractService {
  public counter = this.engine.signal<number>(0, 'react-example:counter')

  public inc = () => {
    this.counter.value += 1
  }
}

const engine = new ReactiveEngine()

export const ReactCounterExample = () => {
  const logic = engine.inject(CounterLogic)
  const counter = engine.use(logic.counter)

  return (
    <div>
      <div>React Signal Example</div>
      <code>{counter}</code>
      <button onClick={logic.inc}>+ INC</button>
    </div>
  )
}
```

</details>
</div>

<div>
<details>
<summary>Vue 3 Integration (Click to expand)</summary>

```vue
<script setup lang="ts">
import { AbstractService } from '@pravosleva/reactive-engine'
import { ReactiveEngine } from '@pravosleva/reactive-engine/vue'

class CounterLogic extends AbstractService {
  public counter = this.engine.signal<number>(0, 'vue-example:counter')

  public inc = () => {
    this.counter.value += 1
  }
}

const engine = new ReactiveEngine()
const logic = engine.inject(CounterLogic)
const counter = engine.use(logic.counter)
</script>

<template>
  <div>
    <div>Vue 3 Signal Example</div>
    <code>{{ counter }}</code>
    <button @click="logic.inc">+ INC</button>
  </div>
</template>
```

</details>
</div>

<div>
<details>
<summary>Angular 16+ Integration (Click to expand)</summary>

```ts
import { Component } from '@angular/core'
import { AbstractService } from '@pravosleva/reactive-engine'
import { ReactiveEngine } from '@pravosleva/reactive-engine/angular'

class CounterLogic extends AbstractService {
  public counter = this.engine.signal<number>(0, 'angular-example:counter')

  public inc = () => {
    this.counter.value += 1
  }
}

@Component({
  selector: 'app-counter-example',
  standalone: true,
  template: `
    <div>
      <div>Angular 16+ Signal Example</div>
      <code>{{ counter() }}</code>
      <button (click)="logic.inc()">+ INC</button>
    </div>
  `,
})
export class AngularCounterComponent {
  private engine = new ReactiveEngine()
  public logic = this.engine.inject(CounterLogic)
  public counter = this.engine.use(this.logic.counter)
}
```

</details>
</div>

<div>
<details>
<summary>⚡️ Experimental Fine-Grained DOM / JSX Renderer (No Virtual DOM — Click to expand)</summary>

Zero-VDOM renderer (`~1.9 kB` gzipped) that binds signals directly to real DOM `Text` nodes, attributes, and individual CSS properties without component re-renders.

**1. Basic Counter & Scoped DI (`CounterLogic`)**

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { AbstractService, ReactiveEngine } from '@pravosleva/reactive-engine'
import { mount } from '@pravosleva/reactive-engine/dom'

class CounterLogic extends AbstractService {
  public counter = this.engine.signal<number>(0, 'dom-example:counter')

  public inc = () => {
    this.counter.value += 1
  }
}

export const DomCounterExample = (_props: Record<string, unknown>, engine: ReactiveEngine) => {
  const logic = engine.inject(CounterLogic)

  return (
    <div>
      <div>Fine-Grained DOM JSX Example</div>
      <code>{logic.counter}</code>
      <button onClick={logic.inc}>+ INC</button>
    </div>
  )
}

// Mount directly to a DOM container (returns { engine, unmount })
mount(document.getElementById('app')!, DomCounterExample, new ReactiveEngine())
```

**2. Keyed Lists (`<For>`), Conditional Rendering (`<Show>`) & Fine-Grained Styles**

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { ReactiveEngine, type Signal } from '@pravosleva/reactive-engine'
import { For, Show, mount } from '@pravosleva/reactive-engine/dom'

interface TodoItem {
  id: number
  title: string
  done: Signal<boolean>
}

export const DomListExample = (_props: Record<string, unknown>, engine: ReactiveEngine) => {
  const items = engine.signal<TodoItem[]>([
    { id: 1, title: 'Zero-GC Scheduler', done: engine.signal(true) },
    { id: 2, title: 'Fine-Grained DOM JSX', done: engine.signal(false) },
  ])

  const toggle = (item: TodoItem) => {
    item.done.value = !item.done.value
  }

  return (
    <Show when={() => items.value.length > 0} fallback={<p>No items</p>}>
      <ul>
        <For each={items} keyFn={(item) => item.id}>
          {(item) => (
            <li
              onClick={() => toggle(item)}
              style={{
                cursor: 'pointer',
                textDecoration: () => (item.done.value ? 'line-through' : 'none'),
                opacity: () => (item.done.value ? 0.6 : 1),
              }}
            >
              {item.title}
            </li>
          )}
        </For>
      </ul>
    </Show>
  )
}

mount(document.getElementById('list-app')!, DomListExample, new ReactiveEngine())
```

**Benchmark Summary (Zero-VDOM JSX vs Native UI Frameworks)**

1. **Synthetic 1,000-Row Table (`jsdom`, 500 point updates):**
   * `@pravosleva/reactive-engine/dom`: **`1.58 ms`**
   * `React 19` (with `React.memo` rows): **`2,871.17 ms`** (**1,815× faster**)
   * `React 19` (unmemoized): **`12,344.48 ms`** (**7,813× faster**)

2. **Real-World App (`ADS-B Live Radar`, 1,500 aircraft + Leaflet map, Playwright + CDP, native implementations without adapters):**

| UI Stack | Bundle Gzip | Boot + 1,500 Rows | 30 UI Cycles | JS Heap (after GC) |
| :--- | :---: | :---: | :---: | :---: |
| **`@pravosleva/reactive-engine/dom`** | **`56.52 kB` (#1)** | **`1,016.4 ms` (#1)** | `14,212.4 ms` | **`7.54 MB` (#1)** |
| `Preact + @preact/signals` | `57.37 kB` | `1,085.7 ms` | `14,485.6 ms` | `9.53 MB` |
| `Vue 3.5+` (Native Composition API) | `73.83 kB` | `1,099.5 ms` | `13,830.6 ms` | `8.12 MB` |
| `Angular 20+` (Native Zoneless Signals) | `88.24 kB` | `1,192.7 ms` | `14,508.6 ms` | `7.94 MB` |
| `React 19` (`React.memo` + hooks) | `116.58 kB` | `1,309.8 ms` | `14,128.4 ms` | `12.32 MB` |

3. **Interactive 3D Game Engine & Scenario Editor ([Live PWA Demo](https://pravosleva.pro/reactive-3d-engine):**
   * Built with `@pravosleva/reactive-engine` (DI services, zero-allocation frame loop, reactive scenario rules), `@pravosleva/reactive-engine/dom` (HUD, overlays, mission editor), `@pravosleva/reactive-engine/router` (hash routing), and **Three.js** — installable as an offline-ready PWA on desktop and mobile.

</details>
</div>
