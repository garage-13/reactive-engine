---
layout: doc
prev:
  text: Быстрый старт с Vanilla JS и DOM
  link: '/guides/quick-start/vanilla'
next:
  text: Паттерны управления состоянием
  link: '/guides/state-management-patterns/'
---

# Быстрый старт с Fine-Grained DOM и JSX (Zero-VDOM)

Подмодуль **`@pravosleva/reactive-engine/dom`** (`~1.9 kB` в gzip) — это экспериментальный декларативный рендерер без виртуального DOM (Virtual DOM). Он привязывает сигналы и `computed` напрямую к текстовым узлам `Text`, атрибутам и отдельным CSS-свойствам реального DOM, обеспечивая точечные обновления за микросекунды без перерисовки компонентов.

## Установка

```bash
yarn add @pravosleva/reactive-engine
```

## Настройка TypeScript (`tsconfig.json`)

Укажите `jsxImportSource` глобально в `tsconfig.json` или точечно в начале отдельного `.tsx`-файла (что позволяет использовать `@pravosleva/reactive-engine/dom` даже внутри существующего React-приложения):

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pravosleva/reactive-engine/dom"
  }
}
```

## Базовый пример: счётчик и контекстный `inject()`

Как и в Angular 20+, вложенные компоненты могут запрашивать сервисы из DI-контейнера через функцию `inject()` без проброса пропсов и экземпляра `engine`:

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

// При удалении приложения автоматически отписывает все DOM-эффекты
// unmount()
```

## Keyed-списки (`<For>`), условный рендер (`<Show>`) и точечные стили

* **`<For each={signal} keyFn={...}>`** переиспользует существующие DOM-узлы при сортировке и фильтрации, а при удалении элемента очищает только его внутренний скоуп эффектов.
* **`<Show when={cond} fallback={...}>`** монтирует активную ветку и каскадно отписывает все её эффекты при переключении условия.
* **`style={...}`** обновляет конкретное CSS-свойство без пересоздания объекта стилей на каждый тик.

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
    { id: 1, title: 'Zero-GC планировщик', done: this.engine.signal(true) },
    { id: 2, title: 'Fine-Grained DOM JSX', done: this.engine.signal(false) },
  ])

  public toggle(item: TodoItem) {
    item.done.value = !item.done.value
  }
}

const TodoList = () => {
  const store = inject(TodoService)

  return (
    <Show when={() => store.items.value.length > 0} fallback={<p>Список пуст</p>}>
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
