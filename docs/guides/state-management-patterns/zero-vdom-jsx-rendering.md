# Декларативный Zero-VDOM рендеринг в JSX (`/dom`)

Пакет **`@pravosleva/reactive-engine/dom`** (`~2.2 kB` Gzip) предоставляет тонкий декларативный слой поверх реального DOM без Virtual DOM, диффинга деревьев и лишних аллокаций памяти.

Ключевое отличие от React и других VDOM-библиотек: **функция компонента вызывается ровно один раз при монтировании**. Динамические сигналы и функции-геттеры привязываются точечно к конкретным текстовым узлам `Text`, атрибутам или отдельным CSS-свойствам, поэтому при обновлении данных браузер меняет только целевой узел за O(1).

## Настройка JSX в TypeScript (`tsconfig.json`)

Чтобы использовать JSX без React, укажите в `tsconfig.json` источник JSX-рантайма (либо добавьте прагму `/** @jsxImportSource @pravosleva/reactive-engine/dom */` в начало файла):

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pravosleva/reactive-engine/dom"
  }
}
```

## Базовый паттерн: прямые привязки сигналов

В JSX можно передавать сам сигнал (`count`), вычисляемое свойство (`isEven`) или функцию-геттер `() => ...`:

```tsx
/** @jsxImportSource @pravosleva/reactive-engine/dom */
import { ReactiveEngine } from '@pravosleva/reactive-engine'
import { mount } from '@pravosleva/reactive-engine/dom'

const engine = new ReactiveEngine()
const count = engine.signal(0)
const isEven = engine.computed(() => count.value % 2 === 0)

const Counter = () => (
  <div class="counter-card">
    {/* Обновляется только узел Text внутри <h3> */}
    <h3>Значение: {count}</h3>

    {/* Обновляется только свойство style.color и текст внутри <p> */}
    <p style={{ color: () => (isEven.value ? '#10b981' : '#f59e0b') }}>
      {() => (isEven.value ? 'Чётное число' : 'Нечётное число')}
    </p>

    <button type="button" onClick={() => { count.value += 1 }}>
      Увеличить
    </button>
  </div>
)

const mounted = mount(document.getElementById('app')!, Counter, engine)
// При необходимости размонтировать дерево и очистить все подписки:
// mounted.unmount()
```

## Связывание сервисов с JSX через `domInject`

Всю бизнес-логику, таймеры, поллинг и сетевые запросы по-прежнему рекомендуется держать в изолированных сервисах (`BaseREServiceEnhanced` или `AbstractService`), а в JSX-компонентах запрашивать сервис через `domInject`:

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
      <span>Статус: <strong>{telemetry.status}</strong></span>
      <span>Пакетов получено: {telemetry.packets}</span>
      <button type="button" onClick={() => telemetry.startStream()}>
        Отправить пакет
      </button>
    </header>
  )
}

mount(document.getElementById('hud')!, TelemetryHud, new ReactiveEngine())
```

## Условный рендеринг (`Show`) и списки (`For`)

* **`<Show when={...} fallback={...}>`** — монтирует активную ветку в изолированном скоупе. При переключении условия старая ветка и все её эффекты автоматически уничтожаются без утечек памяти.
* **`<For each={...} keyFn={...}>`** — сверяет элементы по ключу `keyFn`, переиспользует существующие DOM-узлы и их внутренние подписки, использует пакетную вставку через `DocumentFragment` при инициализации и `Range.deleteContents()` при массовом удалении строк.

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
      fallback={<p>Нет активных бортов в секторе</p>}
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

## Использование без сборщика (Vanilla JS + UMD)

Рендерер также доступен в виде обычной функции `h(tag, props, ...children)` без транспиляции JSX:

```javascript
const { ReactiveEngine, h, Show, For, mount } = window.ReactiveEngineLib

const engine = new ReactiveEngine()
const name = engine.signal('Pilot')

const App = () =>
  h(
    'div',
    { class: 'greeting' },
    'Добро пожаловать, ',
    h('strong', null, name),
    '!'
  )

mount(document.getElementById('app'), App, engine)
```

::: tip Альтернативная ветка раннего React
Если посмотреть на код без сборщика с использованием `h()`, он поразительно напоминает ранний React эпохи `React.createElement` — но из альтернативной вселенной, где React изначально стартовал с гранулярных сигналов вместо Virtual DOM. Здесь компонент вызывается всего один раз как конструктор DOM-дерева, а дальше каждый сигнал напрямую управляет своим текстовым узлом `Text`, атрибутом или CSS-свойством — без `memo`, массивов зависимостей и повторных рендеров.
:::

## Антипаттерны и рекомендации

* **Не читайте `.value` напрямую в теле компонента вне геттера:** тело компонента выполняется один раз. Выражение `<span>{count.value}</span>` зафиксирует стартовое значение `0` навсегда. Всегда передавайте либо сам сигнал (`<span>{count}</span>`), либо функцию-геттер (`<span>{() => count.value * 2}</span>`).
* **Используйте `onCleanup` / `onMount` для ручных подписок:** если внутри компонента вы вручную вешаете глобальный слушатель `window.addEventListener`, зарегистрируйте его снятие через `onCleanup(() => window.removeEventListener(...))` из `@pravosleva/reactive-engine/dom`.
