---
layout: doc
prev:
  text: Quick Start with Vanilla JS & DOM
  link: '/en/guides/quick-start/vanilla'
next:
  text: State Management Patterns
  link: '/en/guides/state-management-patterns/'
---

# Quick Start with Fine-Grained DOM & JSX (Zero-VDOM)

The **`@pravosleva/reactive-engine/dom`** sub-package (`~1.9 kB` gzipped) is an experimental declarative renderer without a Virtual DOM. It binds signals and `computed` values directly to real DOM `Text` nodes, attributes, and individual CSS properties, delivering microsecond-level surgical updates without component re-renders.

## Installation

```bash
yarn add @pravosleva/reactive-engine
```

## TypeScript Configuration (`tsconfig.json`)

Set `jsxImportSource` globally in `tsconfig.json` or per-file via a pragma comment at the top of a `.tsx` file (allowing you to use `@pravosleva/reactive-engine/dom` even side-by-side inside an existing React application):

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pravosleva/reactive-engine/dom"
  }
}
```

## Basic Example: Counter & Contextual `inject()`

Just like in Angular 20+, nested components can resolve services from the DI container via `inject()` without prop drilling or passing the `engine` instance explicitly:

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { AbstractService, ReactiveEngine } from '@pravosleva/reactive-engine'
import { inject, mount } from '@pravosleva/reactive-engine/dom'

class CounterService extends AbstractService {
  public counter = this.engine.signal<number>(0, 'dom-jsx:counter')
  public doubled = this.engine.computed(() => this.counter.value * 2, 'dom-jsx:doubled')

  public inc = () => {
    this.counter.value += 1
  }
}

const CounterDisplay = () => {
  const logic = inject(CounterService)
  return (
    <code>
      {logic.counter} | x2 = {logic.doubled}
    </code>
  )
}

const App = () => {
  const logic = inject(CounterService)
  return (
    <section>
      <CounterDisplay />
      <button onClick={logic.inc}>+ INC</button>
    </section>
  )
}

const { unmount } = mount(document.getElementById('app')!, App, new ReactiveEngine())

// Automatically disposes all DOM effects when unmounted
// unmount()
```

## Keyed Lists (`<For>`), Conditional Rendering (`<Show>`) & Fine-Grained Styles

* **`<For each={signal} keyFn={...}>`** reuses existing DOM nodes on reordering and filtering, disposing only the removed item's internal effect scope.
* **`<Show when={cond} fallback={...}>`** mounts the active branch and cascades cleanup to all inner effects when the condition toggles.
* **`style={...}`** updates an individual CSS property without reallocating a style object on every tick.

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { AbstractService, ReactiveEngine, type Signal } from '@pravosleva/reactive-engine'
import { For, Show, inject, mount } from '@pravosleva/reactive-engine/dom'

interface TodoItem {
  id: number
  title: string
  done: Signal<boolean>
}

class TodoService extends AbstractService {
  public items = this.engine.signal<TodoItem[]>([
    { id: 1, title: 'Zero-GC Scheduler', done: this.engine.signal(true) },
    { id: 2, title: 'Fine-Grained DOM JSX', done: this.engine.signal(false) },
  ])

  public toggle(item: TodoItem) {
    item.done.value = !item.done.value
  }
}

const TodoList = () => {
  const store = inject(TodoService)

  return (
    <Show when={() => store.items.value.length > 0} fallback={<p>No items</p>}>
      <ul>
        <For each={store.items} keyFn={(item) => item.id}>
          {(item) => (
            <li
              onClick={() => store.toggle(item)}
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

mount(document.getElementById('list-app')!, TodoList, new ReactiveEngine())
```
