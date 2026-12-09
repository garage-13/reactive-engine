# Клиентский роутинг на сигналах (`@pravosleva/reactive-engine/router`)

Модуль **`@pravosleva/reactive-engine/router`** (`~1.4 kB` Gzip) реализует декларативную навигацию поверх реактивных сигналов ядра и Zero-VDOM рендерера `/dom`.

Каждый элемент состояния маршрута (`path`, `params`, `query`, `matched`) является стандартным `ISignalLike`, поэтому его можно читать как в JSX-компонентах, так и внутри сервисов (`AbstractService`) или вычисляемых свойств (`computed`).

## Инициализация роутера (`createRouter`)

Роутер поддерживает два режима:
* **`history`** (по умолчанию) — использует HTML5 History API (`pushState` / `popstate`) с поддержкой базового префикса `base`.
* **`hash`** — использует `window.location.hash` (`#/flight/a8304e`), что позволяет запускать SPA на статическом хостинге, GitHub Pages или напрямую из локального файла без настройки серверного fallback.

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
    <h2>Обзор воздушного пространства</h2>
    <p>Выберите рейс из списка для просмотра телеметрии.</p>
  </section>
)

const FlightDetailsPage = () => {
  const router = useRouter()

  return (
    <section>
      <h2>Карточка борта: {() => router.params.value.hex}</h2>
      <p>Активная вкладка: {() => router.query.value.tab ?? 'general'}</p>
      <button type="button" onClick={() => router.back()}>
        ← Назад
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
    { path: '*', component: () => <div>404 — Страница не найдена</div> },
  ],
})

const App = () => (
  <div class="app-shell">
    <nav class="top-nav">
      <Link to="/" exact activeClass="is-active">
        Радар
      </Link>
      <Link to="/flight/a8304e?tab=route" activeClass="is-active">
        Рейс A8304E
      </Link>
    </nav>

    <main>
      <RouterView router={router} fallback={<div>Маршрут не найден</div>} />
    </main>
  </div>
)

mount(document.getElementById('app')!, App, engine)
```

## Навигационные хуки (`beforeEnter`) и редиректы

Каждый маршрут может определить синхронный guard `beforeEnter(ctx)`, который получает `{ path, params, query }`:
* возврат `true` разрешает переход;
* возврат `false` отменяет навигацию;
* возврат строки (например, `'/login'`) выполняет автоматический редирект (`replaceState`).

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

## Жизненный цикл страниц в `<RouterView>`

При переходе с одного маршрута на другой `<RouterView>` автоматически вызывает `disposeScope` для предыдущего компонента страницы:
* все JSX-привязки, вложенные `<Show>`, `<For>` и хуки `onCleanup` ушедшей страницы мгновенно отписываются от сигналов;
* навигационное меню (`<Link>`) при этом **не перерисовывается** — обновляется только CSS-класс `.active` у соответствующей ссылки `<a>`.

## Интеграция с сервисами (`AbstractService`)

Поскольку `router.params` и `router.query` являются обычными сигналами ядра, вы можете передавать их напрямую как источник зависимостей в `engine.resource()` внутри сервиса:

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
